/**
 * AgentBridge: WebSocket implementation of AgentPort in the PWA.
 * Created by main.ts and passed to App.svelte.
 *
 * Connects to the MCP bridge server over WebSocket (localhost only).
 * Implements request/response with request-ID replay for reconnects.
 */

import type {
  AgentEvent,
  AgentPort,
  ErrorMessage,
  ProtocolMessage,
  RequestMessage,
  ResultMessage,
} from '../core/commands/AgentPort';
import { PROTOCOL_VERSION } from '../core/commands/AgentPort';
import type { CommandOutcome } from '../core/commands/types';

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  method: string;
  params: Record<string, unknown>;
}

export class AgentBridge implements AgentPort {
  private ws: WebSocket | null = null;
  private connected = false;
  private requestId = 0;
  private pending = new Map<string, PendingRequest>();
  private eventHandlers = new Set<(event: AgentEvent) => void>();
  private connectionHandlers = new Set<(connected: boolean) => void>();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private url = '';
  private token = '';

  get connected(): boolean {
    return this.connected;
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

      const onOpen = () => {
        this.connected = true;
        this.notifyConnectionChange(true);
        resolve();
      };
      const onError = (event: Event) => {
        this.connected = false;
        this.notifyConnectionChange(false);
        reject(new Error(`WebSocket error: ${event}`));
      };
      const onClose = () => {
        this.connected = false;
        this.notifyConnectionChange(false);
        // Attempt reconnect after 2 seconds
        if (this.url) {
          this.reconnectTimer = setTimeout(() => {
            void this.doConnect().catch(() => {});
          }, 2000);
        }
      };
      const onMessage = (event: MessageEvent) => {
        this.handleMessage(event.data);
      };

      this.ws.addEventListener('open', onOpen);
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
    this.url = '';
    this.token = '';
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.connected = false;
    this.notifyConnectionChange(false);
  }

  sendCommand<T = unknown>(
    method: string,
    params: Record<string, unknown>,
  ): Promise<CommandOutcome<T>> {
    if (!this.connected || !this.ws) {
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

  onConnectionChange(handler: (connected: boolean) => void): () => void {
    this.connectionHandlers.add(handler);
    return () => this.connectionHandlers.delete(handler);
  }

  private handleMessage(data: string): void {
    let message: ProtocolMessage;
    try {
      message = JSON.parse(data) as ProtocolMessage;
    } catch {
      return;
    }
    if (message.version !== PROTOCOL_VERSION) return;

    if ('method' in message) {
      // This is an event from the server (shouldn't happen in this direction)
      return;
    }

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

  /** Called by the app to emit events to the agent. */
  emitEvent(event: AgentEvent): void {
    if (!this.connected || !this.ws) return;
    const message = {
      version: PROTOCOL_VERSION,
      type: 'event',
      event,
    };
    this.ws.send(JSON.stringify(message));
  }

  private notifyConnectionChange(connected: boolean): void {
    for (const handler of this.connectionHandlers) {
      handler(connected);
    }
  }

  /** Called by the app to handle incoming events from the server. */
  handleServerEvent(event: AgentEvent): void {
    for (const handler of this.eventHandlers) {
      handler(event);
    }
  }
}
