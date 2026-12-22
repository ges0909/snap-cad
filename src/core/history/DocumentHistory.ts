/** Undo/redo stacks of serialized documents. */
export class DocumentHistory {
  private undoStack: string[] = [];
  private redoStack: string[] = [];

  constructor(private readonly limit = 100) {}

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }
  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /** Stores the state before a change; the oldest entry drops past the limit. */
  record(content: string): void {
    this.undoStack.push(content);
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack = [];
  }

  /** Returns the state to restore, or undefined when there is nothing to undo. */
  undo(current: string): string | undefined {
    const previous = this.undoStack.pop();
    if (previous === undefined) return undefined;
    this.redoStack.push(current);
    return previous;
  }

  /** Returns the state to restore, or undefined when there is nothing to redo. */
  redo(current: string): string | undefined {
    const next = this.redoStack.pop();
    if (next === undefined) return undefined;
    this.undoStack.push(current);
    return next;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}
