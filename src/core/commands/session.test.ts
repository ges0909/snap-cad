import { describe, expect, it } from 'vitest';
import {
  beginAgentSession,
  createIdleSession,
  endAgentSession,
  isLocked,
  isTimedOut,
  stopAgentSession,
  touchSession,
} from './session';

describe('session lock', () => {
  it('starts in idle state', () => {
    const session = createIdleSession();
    expect(session.state).toBe('idle');
    expect(isLocked(session)).toBe(false);
  });

  it('beginAgentSession transitions idle → agent_running', () => {
    const idle = createIdleSession();
    const running = beginAgentSession(idle, 1000);
    expect(running.state).toBe('agent_running');
    expect(isLocked(running)).toBe(true);
  });

  it('endAgentSession releases to idle', () => {
    const running = beginAgentSession(createIdleSession(), 1000);
    const ended = endAgentSession(running);
    expect(ended.state).toBe('idle');
    expect(isLocked(ended)).toBe(false);
  });

  it('stopAgentSession ends session immediately', () => {
    const running = beginAgentSession(createIdleSession(), 1000);
    const stopped = stopAgentSession(running);
    expect(stopped.state).toBe('idle');
    expect(isLocked(stopped)).toBe(false);
  });

  it('touchSession updates lastActivity', () => {
    const running = beginAgentSession(createIdleSession(), 1000);
    const touched = touchSession(running, 2000);
    expect(touched.lastActivity).toBe(2000);
  });

  it('isTimedOut detects silence timeout', () => {
    const running = beginAgentSession(createIdleSession(), 1000);
    // timeoutMs is 30000 by default
    expect(isTimedOut(running, 1000 + 29000)).toBe(false);
    expect(isTimedOut(running, 1000 + 31000)).toBe(true);
  });

  it('isTimedOut returns false when not agent_running', () => {
    const idle = createIdleSession();
    expect(isTimedOut(idle, 999999)).toBe(false);
  });

  it('beginAgentSession is no-op when already running', () => {
    const running = beginAgentSession(createIdleSession(), 1000);
    const again = beginAgentSession(running, 2000);
    expect(again.lastActivity).toBe(1000);
  });

  it('endAgentSession is no-op when not running', () => {
    const idle = createIdleSession();
    const ended = endAgentSession(idle);
    expect(ended.state).toBe('idle');
  });
});
