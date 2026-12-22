import { describe, expect, it } from 'vitest';
import { DocumentHistory } from './DocumentHistory';

describe('DocumentHistory', () => {
  it('undoes and redoes in order', () => {
    const history = new DocumentHistory();
    expect(history.canUndo).toBe(false);
    history.record('a');
    history.record('b');
    expect(history.undo('c')).toBe('b');
    expect(history.undo('b')).toBe('a');
    expect(history.undo('a')).toBeUndefined();
    expect(history.canRedo).toBe(true);
    expect(history.redo('a')).toBe('b');
    expect(history.redo('b')).toBe('c');
    expect(history.redo('c')).toBeUndefined();
  });

  it('drops the redo branch on a new change', () => {
    const history = new DocumentHistory();
    history.record('a');
    history.undo('b');
    history.record('a');
    expect(history.canRedo).toBe(false);
  });

  it('keeps at most the limit and forgets the oldest state', () => {
    const history = new DocumentHistory(2);
    history.record('a');
    history.record('b');
    history.record('c');
    expect(history.undo('d')).toBe('c');
    expect(history.undo('c')).toBe('b');
    expect(history.undo('b')).toBeUndefined();
  });

  it('clears both stacks', () => {
    const history = new DocumentHistory();
    history.record('a');
    history.undo('b');
    history.record('c');
    history.clear();
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(false);
  });
});
