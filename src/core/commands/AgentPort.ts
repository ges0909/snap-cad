/**
 * AgentPort: interface the UI uses to talk to an agent.
 * Lives in core like FileStorageProvider. Pure TypeScript.
 *
 * The PWA creates a concrete implementation (AgentBridge adapter)
 * and passes it to the UI. The UI calls methods on this interface;
 * the implementation relays messages over WebSocket to the MCP server.
 */

import type { SnapCadDocument } from '../storage/DocumentSchema';
import type { CommandOutcome } from './types';
import type { AgentSession } from './session';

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

export interface ResultMessage {
  version: typeof PROTOCOL_VERSION;
  id: string;
  result: unknown;
}

export interface ErrorMessage {
  version: typeof PROTOCOL_VERSION;
  id: string;
  error: { code: string; message: string };
}

export interface ReadyMessage {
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

  /** Send a command to the agent and wait for the result. */
  sendCommand<T = unknown>(
    method: string,
    params: Record<string, unknown>,
  ): Promise<CommandOutcome<T>>;

  /** Subscribe to events from the app. */
  onEvent(handler: (event: AgentEvent) => void): () => void;

  /** Emit an event from the app to the agent. */
  emitEvent(event: AgentEvent): void;

  /** Subscribe to connection state changes and failures. */
  onConnectionChange(
    handler: (connected: boolean, error?: AgentConnectionError) => void,
  ): () => void;
}

// ---------------------------------------------------------------------------
// Well-known command methods
// ---------------------------------------------------------------------------

export const AgentMethods = {
  // Session
  BEGIN_SESSION: 'agent.beginSession',
  END_SESSION: 'agent.endSession',
  STOP_SESSION: 'agent.stopSession',

  // Create
  ADD_LINE: 'entity.addLine',
  ADD_POLYLINE: 'entity.addPolyline',
  ADD_RECTANGLE: 'entity.addRectangle',
  ADD_CIRCLE: 'entity.addCircle',
  ADD_ARC: 'entity.addArc',
  ADD_LAYER: 'layer.add',

  // Edit
  MOVE: 'entity.move',
  COPY: 'entity.copy',
  ROTATE: 'entity.rotate',
  MIRROR: 'entity.mirror',
  SCALE: 'entity.scale',
  OFFSET: 'entity.offset',
  DELETE: 'entity.delete',
  SET_LAYER: 'entity.setLayer',
  LINEAR_DUPLICATE: 'entity.linearDuplicate',
  POLAR_DUPLICATE: 'entity.polarDuplicate',

  // Dimensions
  ADD_DIMENSION_LINEAR: 'dimension.addLinear',
  ADD_DIMENSION_ALIGNED: 'dimension.addAligned',
  ADD_DIMENSION_RADIAL: 'dimension.addRadial',
  ADD_DIMENSION_ANGULAR: 'dimension.addAngular',
  ADD_DIMENSION_AUTO: 'dimension.addAuto',
  SET_DIMENSION_TEXT: 'dimension.setText',
  SET_DIMENSION_TOLERANCE: 'dimension.setTolerance',

  // Queries
  LIST_ENTITIES: 'query.listEntities',
  GET_ENTITY: 'query.getEntity',
  GET_BOUNDS: 'query.getBounds',
  GET_ANCHORS: 'query.getAnchors',
  MEASURE: 'query.measure',
  INTERSECTIONS: 'query.intersections',
  SNAP_POINTS: 'query.snapPoints',
  GET_DOCUMENT_INFO: 'query.getDocumentInfo',

  // Validation
  VALIDATE: 'query.validate',
} as const;
