export interface UndoAction {
  id: string;
  description: string;
  execute: () => void;
  undo: () => void;
  /** Consecutive changes with the same key, such as the ones of a slider, are a single step. */
  mergeKey?: string;
}

/** Applies an edit and adds it to the history. See `UndoAction` for `mergeKey`. */
export type ApplyEdit = (
  description: string,
  execute: () => void,
  undo: () => void,
  mergeKey?: string,
) => void;

/** Longest pause between two changes of the same step. */
const MERGE_WINDOW_MS = 500;

export class UndoStack {
  private stack: UndoAction[] = [];
  private redoStack: UndoAction[] = [];
  private maxSize: number;
  private lastPushTime = Number.NEGATIVE_INFINITY;

  constructor(maxSize = 50) {
    this.maxSize = maxSize;
  }

  push(action: UndoAction): void {
    const now = Date.now();
    const last = this.stack.at(-1);
    const isSameStep =
      last !== undefined &&
      action.mergeKey !== undefined &&
      last.mergeKey === action.mergeKey &&
      now - this.lastPushTime < MERGE_WINDOW_MS;
    this.lastPushTime = now;
    this.redoStack = [];
    if (isSameStep) {
      this.stack[this.stack.length - 1] = { ...action, undo: last.undo };
      return;
    }

    this.stack.push(action);
    if (this.stack.length > this.maxSize) {
      this.stack.shift();
    }
  }

  undo(): boolean {
    if (this.stack.length === 0) return false;
    const action = this.stack.pop();
    if (!action) return false;
    action.undo();
    this.lastPushTime = Number.NEGATIVE_INFINITY;
    this.redoStack.push(action);
    return true;
  }

  redo(): boolean {
    if (this.redoStack.length === 0) return false;
    const action = this.redoStack.pop();
    if (!action) return false;
    action.execute();
    this.lastPushTime = Number.NEGATIVE_INFINITY;
    this.stack.push(action);
    return true;
  }

  canUndo(): boolean {
    return this.stack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  clear(): void {
    this.stack = [];
    this.redoStack = [];
  }

  getUndoCount(): number {
    return this.stack.length;
  }

  getRedoCount(): number {
    return this.redoStack.length;
  }
}
