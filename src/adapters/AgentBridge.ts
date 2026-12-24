/**
 * AgentBridge: WebSocket implementation of AgentPort in the PWA.
 * Created by main.ts and passed to App.svelte.
 *
 * Connects to the MCP bridge server over WebSocket (localhost only).
 * Handles incoming commands from the MCP server and sends responses back.
 */

import type {
  AgentConnectionError,
  AgentEvent,
  AgentPort,
  CommandHandler,
  ErrorMessage,
  ProtocolMessage,
  RequestMessage,
  ResultMessage,
} from '../core/commands/AgentPort';
import { PROTOCOL_VERSION } from '../core/commands/AgentPort';
import type { CommandOutcome } from '../core/commands/types';

export const AGENT_STORAGE_KEY = 'snapcad.agent';

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  method: string;
  params: Record<string, unknown>;
}

export class AgentBridge implements AgentPort {
  private ws: WebSocket | null = null;
  private isConnected = false;
  private requestId = 0;
  private pending = new Map<string, PendingRequest>();
  private eventHandlers = new Set<(event: AgentEvent) => void>();
  private connectionHandlers = new Set<
    (connected: boolean, error?: AgentConnectionError) => void
  >();
  private connectionError: AgentConnectionError | undefined;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private url = '';
  private token = '';
  private commandHandler: CommandHandler | null = null;
  /** Cache of processed command results for request-ID idempotency (last 100). */
  private processedCommands = new Map<string, unknown>();

  get connected(): boolean {
    return this.isConnected;
  }

  /** Set the handler for incoming commands from the MCP server. */
  setCommandHandler(handler: CommandHandler): void {
    this.commandHandler = handler;
  }

  async connect(url: string, token: string): Promise<void> {
    this.url = url;
    this.token = token;
    return this.doConnect();
  }

  private doConnect(): Promise<void> {
    return new Promise((resolve, reject) => {
      const wsUrl = `${this.url}?token=${encodeURIComponent(this.token)}`;
      this.ws = new WebSocket(wsUrl);

      const onError = (event: Event) => {
        this.isConnected = false;
        this.notifyConnectionChange(false, 'connection');
        reject(new Error(`WebSocket error: ${event}`));
      };
      const onClose = (event: CloseEvent) => {
        this.isConnected = false;
        const authRejected = event.code === 4001 || event.code === 4002;
        let error: AgentConnectionError | undefined;
        if (authRejected) {
          this.url = '';
          this.token = '';
          this.clearStoredPairing();
          error = 'auth';
        } else if (this.url) {
          error = 'connection';
        }
        this.notifyConnectionChange(false, error);
        reject(
          new Error(event.reason || `WebSocket closed with code ${event.code}`),
        );
        // Attempt reconnect after 2 seconds
        if (this.url) {
          this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            void this.doConnect().catch(() => {});
          }, 2000);
        }
      };
      const onMessage = (event: MessageEvent) => {
        void this.handleMessage(event.data, () => {
          this.isConnected = true;
          // Remember pairing only after the server confirmed it.
          try {
            localStorage.setItem(
              AGENT_STORAGE_KEY,
              JSON.stringify({ url: this.url, token: this.token }),
            );
          } catch {
            // Storage unavailable (e.g. tests): persistence is best-effort.
          }
          this.notifyConnectionChange(true);
          resolve();
        });
      };

      this.ws.addEventListener('error', onError);
      this.ws.addEventListener('close', onClose);
      this.ws.addEventListener('message', onMessage);
    });
  }

  disconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    // Forget pairing so reloads do not reconnect automatically.
    this.clearStoredPairing();
    this.url = '';
    this.token = '';
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.isConnected = false;
    this.notifyConnectionChange(false);
  }

  private clearStoredPairing(): void {
    try {
      localStorage.removeItem(AGENT_STORAGE_KEY);
    } catch {
      // Storage unavailable (e.g. tests): ignore.
    }
  }

  sendCommand<T = unknown>(
    method: string,
    params: Record<string, unknown>,
  ): Promise<CommandOutcome<T>> {
    if (!this.isConnected || !this.ws) {
      return Promise.resolve({
        ok: false as const,
        error: { code: 'INVALID_INPUT' as const, message: 'Not connected' },
        document: {} as never,
      });
    }

    const id = `req-${++this.requestId}`;
    const message: RequestMessage = {
      version: PROTOCOL_VERSION,
      id,
      method,
      params,
    };

    return new Promise((resolve) => {
      this.pending.set(id, {
        resolve: (value) => resolve(value as CommandOutcome<T>),
        reject: (error) => {
          resolve({
            ok: false as const,
            error: { code: 'INVALID_INPUT' as const, message: error.message },
            document: {} as never,
          });
        },
        method,
        params,
      });
      this.ws!.send(JSON.stringify(message));
    });
  }

  onEvent(handler: (event: AgentEvent) => void): () => void {
    this.eventHandlers.add(handler);
    return () => this.eventHandlers.delete(handler);
  }

  onConnectionChange(
    handler: (connected: boolean, error?: AgentConnectionError) => void,
  ): () => void {
    this.connectionHandlers.add(handler);
    // Immediately report the current state so late subscribers (HMR,
    // resubscription) never miss the connection event.
    handler(this.isConnected, this.connectionError);
    return () => this.connectionHandlers.delete(handler);
  }

  private async handleMessage(
    data: string,
    onReady?: () => void,
  ): Promise<void> {
    let message: ProtocolMessage;
    try {
      message = JSON.parse(data) as ProtocolMessage;
    } catch {
      return;
    }
    if (message.version !== PROTOCOL_VERSION) return;
    if ('type' in message) {
      if (message.type === 'ready') onReady?.();
      return;
    }

    // Incoming command from the MCP server (has 'method' field)
    if ('method' in message && message.method) {
      await this.handleIncomingCommand(message);
      return;
    }

    // Response to a request we sent
    const pending = this.pending.get(message.id);
    if (!pending) return;
    this.pending.delete(message.id);

    if ('error' in message) {
      const err = message as ErrorMessage;
      pending.reject(new Error(err.error.message));
    } else {
      const result = message as ResultMessage;
      pending.resolve(result.result);
    }
  }

  private async handleIncomingCommand(message: RequestMessage): Promise<void> {
    if (!this.ws || !this.commandHandler) return;

    // Request-ID idempotency: a repeated ID returns the cached result
    // instead of executing the command again (reconnect replay).
    const cached = this.processedCommands.get(message.id);
    if (cached !== undefined) {
      this.ws.send(
        JSON.stringify({
          version: PROTOCOL_VERSION,
          id: message.id,
          result: cached,
        }),
      );
      return;
    }

    try {
      const result = await this.commandHandler(
        message.method,
        message.params ?? {},
      );
      this.rememberCommand(message.id, result);
      const response = {
        version: PROTOCOL_VERSION,
        id: message.id,
        result,
      };
      this.ws.send(JSON.stringify(response));
    } catch (error) {
      const response = {
        version: PROTOCOL_VERSION,
        id: message.id,
        error: {
          code: 'COMMAND_ERROR',
          message: error instanceof Error ? error.message : String(error),
        },
      };
      this.ws.send(JSON.stringify(response));
    }
  }

  /** Remember a processed command result for request-ID replay (capped at 100). */
  private rememberCommand(id: string, result: unknown): void {
    this.processedCommands.set(id, result);
    if (this.processedCommands.size > 100) {
      const oldest = this.processedCommands.keys().next().value;
      if (oldest !== undefined) this.processedCommands.delete(oldest);
    }
  }

  /** Called by the app to emit events to the agent. */
  emitEvent(event: AgentEvent): void {
    if (!this.isConnected || !this.ws) return;
    const message = {
      version: PROTOCOL_VERSION,
      type: 'event',
      event,
    };
    this.ws.send(JSON.stringify(message));
  }

  private notifyConnectionChange(
    connected: boolean,
    error?: AgentConnectionError,
  ): void {
    this.connectionError = connected ? undefined : error;
    for (const handler of this.connectionHandlers) {
      handler(connected, this.connectionError);
    }
  }

  /** Called by the app to handle incoming events from the server. */
  handleServerEvent(event: AgentEvent): void {
    for (const handler of this.eventHandlers) {
      handler(event);
    }
  }
}
