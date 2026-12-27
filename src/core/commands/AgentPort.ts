/**
 * AgentPort: interface the UI uses to talk to an agent.
 * Lives in core like FileStorageProvider. Pure TypeScript.
 *
 * The PWA creates a concrete implementation (AgentBridge adapter)
 * and passes it to the UI. The UI calls methods on this interface;
 * the implementation relays messages over WebSocket to the MCP server.
 */

// ---------------------------------------------------------------------------
// Protocol types
// ---------------------------------------------------------------------------
export const PROTOCOL_VERSION = 1 as const;

export interface RequestMessage {
  version: typeof PROTOCOL_VERSION;
  id: string;
  method: string;
  params: Record<string, unknown>;
}

interface ResultMessage {
  version: typeof PROTOCOL_VERSION;
  id: string;
  result: unknown;
}

interface ErrorMessage {
  version: typeof PROTOCOL_VERSION;
  id: string;
  error: { code: string; message: string };
}

interface ReadyMessage {
  version: typeof PROTOCOL_VERSION;
  type: 'ready';
}

export type ProtocolMessage =
  RequestMessage | ResultMessage | ErrorMessage | ReadyMessage;

// ---------------------------------------------------------------------------
// Events from the app to the agent
// ---------------------------------------------------------------------------

export type AgentEvent =
  | {
      type: 'selectionChanged';
      entityIds: string[];
      dimensionIds: string[];
      hatchIds: string[];
    }
  | { type: 'sessionStopped' }
  | { type: 'documentChanged'; revision: number };

// ---------------------------------------------------------------------------
// AgentPort interface
// ---------------------------------------------------------------------------

/** Handler for incoming commands from the agent bridge. */
export type CommandHandler = (
  method: string,
  params: Record<string, unknown>,
) => Promise<unknown>;

/** Kind of connection failure reported to the UI. */
export type AgentConnectionError = 'auth' | 'connection';

export interface AgentPort {
  /** Current connection state. */
  readonly connected: boolean;

  /** Register the handler for incoming commands from the agent. */
  setCommandHandler(handler: CommandHandler): void;

  /** Connect to the agent bridge. */
  connect(url: string, token: string): Promise<void>;

  /** Disconnect from the agent bridge. */
  disconnect(): void;

  /** Emit an event from the app to the agent. */
  emitEvent(event: AgentEvent): void;

  /** Subscribe to connection state changes and failures. */
  onConnectionChange(
    handler: (connected: boolean, error?: AgentConnectionError) => void,
  ): () => void;
}
