/**
 * Session lock state machine for agent drawing.
 * Pure TypeScript: no DOM, no host globals.
 *
 * Lock states: idle → agent running → proposal pending → idle
 */

export type LockState = 'idle' | 'agent_running' | 'proposal_pending';

export interface AgentSession {
  state: LockState;
  /** Timestamp of last agent activity (ms since epoch). */
  lastActivity: number;
  /** Session timeout in ms. */
  timeoutMs: number;
  /** Whether a proposal exists (lock stays after session ends). */
  hasProposal: boolean;
}

export function createIdleSession(): AgentSession {
  return {
    state: 'idle',
    lastActivity: 0,
    timeoutMs: 30000,
    hasProposal: false,
  };
}

export function beginAgentSession(
  session: AgentSession,
  now: number,
): AgentSession {
  if (session.state !== 'idle') return session;
  return {
    ...session,
    state: 'agent_running',
    lastActivity: now,
  };
}

export function endAgentSession(
  session: AgentSession,
): AgentSession {
  if (session.state !== 'agent_running') return session;
  // If a proposal exists, the lock stays in proposal_pending.
  // Otherwise, release directly to idle.
  return {
    ...session,
    state: session.hasProposal ? 'proposal_pending' : 'idle',
  };
}

export function stopAgentSession(session: AgentSession): AgentSession {
  // Stop ends the session at once; the proposal remains for review.
  return {
    ...session,
    state: session.hasProposal ? 'proposal_pending' : 'idle',
  };
}

export function acceptProposalSession(session: AgentSession): AgentSession {
  return {
    ...session,
    state: 'idle',
    hasProposal: false,
  };
}

export function rejectProposalSession(session: AgentSession): AgentSession {
  return {
    ...session,
    state: 'idle',
    hasProposal: false,
  };
}

export function setProposalPending(
  session: AgentSession,
  hasProposal: boolean,
): AgentSession {
  return {
    ...session,
    hasProposal,
    state: hasProposal ? 'proposal_pending' : session.state,
  };
}

export function touchSession(
  session: AgentSession,
  now: number,
): AgentSession {
  if (session.state !== 'agent_running') return session;
  return { ...session, lastActivity: now };
}

/** Check if the session has timed out due to silence. */
export function isTimedOut(session: AgentSession, now: number): boolean {
  if (session.state !== 'agent_running') return false;
  return now - session.lastActivity > session.timeoutMs;
}

/** Check if the document is locked against user edits. */
export function isLocked(session: AgentSession): boolean {
  return session.state !== 'idle';
}

/** Actions that are blocked while locked. */
export function isActionBlocked(
  session: AgentSession,
  action: LockedAction,
): boolean {
  if (!isLocked(session)) return false;
  return BLOCKED_WHILE_LOCKED.has(action);
}

export type LockedAction =
  | 'drawing_tool'
  | 'editing_tool'
  | 'undo'
  | 'redo'
  | 'cut'
  | 'paste'
  | 'units_change'
  | 'new_document'
  | 'open_document'
  | 'layer_edit'
  | 'grip'
  | 'nudge'
  | 'record_change';

/** Actions that remain available while locked. */
const ALLOWED_WHILE_LOCKED: ReadonlySet<LockedAction> = new Set();

const BLOCKED_WHILE_LOCKED: ReadonlySet<LockedAction> = new Set([
  'drawing_tool',
  'editing_tool',
  'undo',
  'redo',
  'cut',
  'paste',
  'units_change',
  'new_document',
  'open_document',
  'layer_edit',
  'grip',
  'nudge',
  'record_change',
]);
