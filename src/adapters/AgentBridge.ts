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
  ProtocolMessage,
  RequestMessage,
} from '../core/commands/AgentPort';
import { PROTOCOL_VERSION } from '../core/commands/AgentPort';

export const AGENT_STORAGE_KEY = 'scattocad.agent';

/** Error `code` carried by rejections from AgentBridge.connect() when the URL
 * itself is unusable (unparseable, non-ws(s), or non-localhost). Distinguishable
 * from network/auth failures, which are retryable and must not drop a stored
 * pairing. */
export const INVALID_BRIDGE_URL_CODE = 'INVALID_BRIDGE_URL';

/** Handshake deadline: a server that never sends `ready` must not leave
 * connect() pending forever. */
const HANDSHAKE_TIMEOUT_MS = 10_000;
/** Reconnect backoff: 2s, doubling per consecutive failure, capped at 30s. */
const INITIAL_RECONNECT_DELAY_MS = 2_000;
const MAX_RECONNECT_DELAY_MS = 30_000;

function invalidBridgeUrlError(message: string): Error {
  return Object.assign(new Error(message), { code: INVALID_BRIDGE_URL_CODE });
}

export class AgentBridge implements AgentPort {
  private ws: WebSocket | null = null;
  private isConnected = false;
  private connectionHandlers = new Set<
    (connected: boolean, error?: AgentConnectionError) => void
  >();
  private connectionError: AgentConnectionError | undefined;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private handshakeTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectDelay = INITIAL_RECONNECT_DELAY_MS;
  private url = '';
  private token = '';
  private commandHandler: CommandHandler | null = null;
  /** Cache of processed command results for request-ID idempotency (last 100). */
  private processedCommands = new Map<string, unknown>();
  /** Reject of the latest connect() promise that has not settled yet. */
  private pendingConnectReject: ((error: Error) => void) | null = null;
  /** Last state pushed to handlers; identical notifications are dropped. */
  private lastNotified: {
    connected: boolean;
    error?: AgentConnectionError;
  } | null = null;

  get connected(): boolean {
    return this.isConnected;
  }

  /** Set the handler for incoming commands from the MCP server. */
  setCommandHandler(handler: CommandHandler): void {
    this.commandHandler = handler;
  }

  async connect(url: string, token: string): Promise<void> {
    // The bridge only ever runs on this machine over WebSocket: reject any
    // other scheme or host before a socket is opened (drive-by ?agent= links).
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw invalidBridgeUrlError(`Invalid agent bridge URL: ${url}`);
    }
    if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
      throw invalidBridgeUrlError(
        `Agent bridge URL must use ws: or wss: scheme: ${url}`,
      );
    }
    if (
      parsed.hostname !== 'localhost' &&
      parsed.hostname !== '127.0.0.1' &&
      parsed.hostname !== '[::1]'
    ) {
      throw invalidBridgeUrlError(`Agent bridge URL must be localhost: ${url}`);
    }
    // A manual connect resets the backoff and starts a new notification epoch:
    // identical failures on two separate attempts must both reach subscribers.
    this.reconnectDelay = INITIAL_RECONNECT_DELAY_MS;
    this.lastNotified = null;
    // Re-pairing may connect to a restarted bridge whose request IDs start
    // over; cached results from the previous run must not answer them.
    this.processedCommands.clear();
    this.url = url;
    this.token = token;
    return this.doConnect();
  }

  private doConnect(): Promise<void> {
    // A new handshake is not connected yet, even when it replaces a live socket.
    const wasConnected = this.isConnected;
    this.isConnected = false;
    if (wasConnected) this.notifyConnectionChange(false);
    // Supersede the previous attempt: settle its promise, clear its timers,
    // close its socket. Its handlers go stale because this.ws no longer
    // references that socket.
    this.settlePendingConnect(
      new Error('Connection attempt superseded by a newer connect()'),
    );
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.clearHandshakeTimer();
    this.closeSocket();

    return new Promise((resolve, reject) => {
      const wsUrl = `${this.url}?token=${encodeURIComponent(this.token)}`;
      this.pendingConnectReject = reject;
      let ws: WebSocket;
      try {
        ws = new WebSocket(wsUrl);
      } catch (cause) {
        // Constructor failures are synchronous and non-retryable (for example
        // a blocked port or mixed-content SecurityError). Tag them like URL
        // validation failures so stored invalid pairings are not retried forever.
        const detail = cause instanceof Error ? cause.message : String(cause);
        const error = invalidBridgeUrlError(
          `Invalid agent bridge URL: ${this.url} (${detail})`,
        );
        this.ws = null;
        this.isConnected = false;
        this.clearStoredPairingIfMatch(this.url, this.token);
        this.url = '';
        this.token = '';
        this.notifyConnectionChange(false, 'connection');
        this.settlePendingConnect(error);
        return;
      }
      this.ws = ws;

      const onError = (event: Event) => {
        if (this.ws !== ws) return;
        this.clearHandshakeTimer();
        this.isConnected = false;
        this.notifyConnectionChange(false, 'connection');
        this.settlePendingConnect(new Error(`WebSocket error: ${event}`));
      };
      const onClose = (event: CloseEvent) => {
        if (this.ws !== ws) return;
        this.clearHandshakeTimer();
        this.ws = null;
        this.isConnected = false;
        const authRejected = event.code === 4001 || event.code === 4002;
        let error: AgentConnectionError | undefined;
        if (authRejected) {
          // Drop storage only when the stored pairing matches the rejected
          // credentials: a drive-by URL with a wrong token must not delete a
          // different, still-valid pairing.
          this.clearStoredPairingIfMatch(this.url, this.token);
          this.url = '';
          this.token = '';
          error = 'auth';
        } else if (this.url) {
          error = 'connection';
        }
        this.notifyConnectionChange(false, error);
        this.settlePendingConnect(
          new Error(event.reason || `WebSocket closed with code ${event.code}`),
        );
        this.scheduleReconnect();
      };
      const onMessage = (event: MessageEvent) => {
        if (this.ws !== ws) return;
        void this.handleMessage(ws, event.data, () => {
          this.clearHandshakeTimer();
          // A confirmed handshake resets the reconnect backoff.
          this.reconnectDelay = INITIAL_RECONNECT_DELAY_MS;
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
          this.pendingConnectReject = null;
          resolve();
        });
      };

      // Handshake timeout: reject so main.ts can clean the pairing URL.
      this.handshakeTimer = setTimeout(() => {
        if (this.ws !== ws) return;
        this.handshakeTimer = null;
        this.ws = null;
        ws.close();
        this.isConnected = false;
        this.notifyConnectionChange(false, 'connection');
        this.settlePendingConnect(
          new Error('Agent bridge handshake timed out'),
        );
        this.scheduleReconnect();
      }, HANDSHAKE_TIMEOUT_MS);

      ws.addEventListener('error', onError);
      ws.addEventListener('close', onClose);
      ws.addEventListener('message', onMessage);
    });
  }

  disconnect(): void {
    // Settle a pending connect() so its caller is not left hanging; the
    // rejection changes no state, this method reports the transition.
    this.settlePendingConnect(
      new Error('Disconnected before the connection was established'),
    );
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.clearHandshakeTimer();
    // Forget pairing so reloads do not reconnect automatically.
    this.clearStoredPairing();
    this.url = '';
    this.token = '';
    this.closeSocket();
    this.isConnected = false;
    this.notifyConnectionChange(false);
  }

  /** Close the current socket; null it first so its own close handler sees a
   * stale socket and ignores the event. */
  private closeSocket(): void {
    const ws = this.ws;
    this.ws = null;
    ws?.close();
  }

  /** Reject the unsettled connect() promise, if any, without touching state. */
  private settlePendingConnect(error: Error): void {
    const reject = this.pendingConnectReject;
    this.pendingConnectReject = null;
    reject?.(error);
  }

  private clearHandshakeTimer(): void {
    if (this.handshakeTimer) {
      clearTimeout(this.handshakeTimer);
      this.handshakeTimer = null;
    }
  }

  /** Reconnect with capped exponential backoff; reset on ready/manual connect. */
  private scheduleReconnect(): void {
    if (!this.url || this.reconnectTimer) return;
    const delay = this.reconnectDelay;
    this.reconnectDelay = Math.min(
      this.reconnectDelay * 2,
      MAX_RECONNECT_DELAY_MS,
    );
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.doConnect().catch(() => {});
    }, delay);
  }

  private clearStoredPairing(): void {
    try {
      localStorage.removeItem(AGENT_STORAGE_KEY);
    } catch {
      // Storage unavailable (e.g. tests): ignore.
    }
  }

  /** Remove the stored pairing only when it matches the rejected credentials. */
  private clearStoredPairingIfMatch(url: string, token: string): void {
    try {
      const stored = localStorage.getItem(AGENT_STORAGE_KEY);
      if (!stored) return;
      const pairing = JSON.parse(stored) as { url?: unknown; token?: unknown };
      if (pairing.url === url && pairing.token === token) {
        localStorage.removeItem(AGENT_STORAGE_KEY);
      }
    } catch {
      // Storage unavailable or entry corrupt: ignore.
    }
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
    ws: WebSocket,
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
      await this.handleIncomingCommand(ws, message);
    }
  }

  private async handleIncomingCommand(
    ws: WebSocket,
    message: RequestMessage,
  ): Promise<void> {
    if (this.ws !== ws || !this.commandHandler) return;

    // Request-ID idempotency: a repeated ID returns the cached result
    // instead of executing the command again (reconnect replay).
    const cached = this.processedCommands.get(message.id);
    if (cached !== undefined) {
      ws.send(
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
      // A late completion on a superseded socket must neither answer nor
      // populate the new session's cache.
      if (this.ws !== ws) return;
      this.rememberCommand(message.id, result);
      const response = {
        version: PROTOCOL_VERSION,
        id: message.id,
        result,
      };
      ws.send(JSON.stringify(response));
    } catch (error) {
      if (this.ws !== ws) return;
      const response = {
        version: PROTOCOL_VERSION,
        id: message.id,
        error: {
          code: 'COMMAND_ERROR',
          message: error instanceof Error ? error.message : String(error),
        },
      };
      ws.send(JSON.stringify(response));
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
    const nextError = connected ? undefined : error;
    // Deduplicate identical notifications (e.g. error followed by close).
    const last = this.lastNotified;
    if (last && last.connected === connected && last.error === nextError) {
      return;
    }
    this.lastNotified = { connected, error: nextError };
    this.connectionError = nextError;
    for (const handler of this.connectionHandlers) {
      handler(connected, this.connectionError);
    }
  }
}
