/**
 * Session lock state machine for agent drawing.
 * Pure TypeScript: no DOM, no host globals.
 *
 * Lock states: idle ↔ agent_running. Agent commands apply directly to the
 * document; the app records the history once per session, so the whole
 * session is a single undo step.
 */

export type LockState = 'idle' | 'agent_running';

export interface AgentSession {
  state: LockState;
  /** Timestamp of last agent activity (ms since epoch). */
  lastActivity: number;
  /** Session timeout in ms. */
  timeoutMs: number;
}

export function createIdleSession(): AgentSession {
  return {
    state: 'idle',
    lastActivity: 0,
    timeoutMs: 30000,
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

export function endAgentSession(session: AgentSession): AgentSession {
  if (session.state !== 'agent_running') return session;
  return { ...session, state: 'idle' };
}

export function stopAgentSession(session: AgentSession): AgentSession {
  return { ...session, state: 'idle' };
}

export function touchSession(session: AgentSession, now: number): AgentSession {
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
