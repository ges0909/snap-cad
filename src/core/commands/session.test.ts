import { describe, expect, it } from 'vitest';
import {
  acceptProposalSession,
  beginAgentSession,
  createIdleSession,
  endAgentSession,
  isLocked,
  isTimedOut,
  rejectProposalSession,
  setProposalPending,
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

  it('endAgentSession without proposal releases to idle', () => {
    const running = beginAgentSession(createIdleSession(), 1000);
    const ended = endAgentSession(running);
    expect(ended.state).toBe('idle');
    expect(isLocked(ended)).toBe(false);
  });

  it('endAgentSession with proposal transitions to proposal_pending', () => {
    let running = beginAgentSession(createIdleSession(), 1000);
    running = setProposalPending(running, true);
    const ended = endAgentSession(running);
    expect(ended.state).toBe('proposal_pending');
    expect(isLocked(ended)).toBe(true);
  });

  it('stopAgentSession ends session immediately', () => {
    const running = beginAgentSession(createIdleSession(), 1000);
    const stopped = stopAgentSession(running);
    expect(stopped.state).toBe('idle');
  });

  it('stopAgentSession with proposal keeps lock', () => {
    let running = beginAgentSession(createIdleSession(), 1000);
    running = setProposalPending(running, true);
    const stopped = stopAgentSession(running);
    expect(stopped.state).toBe('proposal_pending');
    expect(isLocked(stopped)).toBe(true);
  });

  it('acceptProposal releases lock', () => {
    let pending = beginAgentSession(createIdleSession(), 1000);
    pending = setProposalPending(pending, true);
    pending = endAgentSession(pending);
    expect(pending.state).toBe('proposal_pending');

    const accepted = acceptProposalSession(pending);
    expect(accepted.state).toBe('idle');
    expect(accepted.hasProposal).toBe(false);
    expect(isLocked(accepted)).toBe(false);
  });

  it('rejectProposal releases lock', () => {
    let pending = beginAgentSession(createIdleSession(), 1000);
    pending = setProposalPending(pending, true);
    pending = endAgentSession(pending);

    const rejected = rejectProposalSession(pending);
    expect(rejected.state).toBe('idle');
    expect(rejected.hasProposal).toBe(false);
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
