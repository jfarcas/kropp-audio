export interface UndoAction {
  id: string;
  description: string;
  execute: () => void;
  undo: () => void;
}

export class UndoStack {
  private stack: UndoAction[] = [];
  private redoStack: UndoAction[] = [];
  private maxSize: number;

  constructor(maxSize = 50) {
    this.maxSize = maxSize;
  }

  push(action: UndoAction): void {
    this.stack.push(action);
    this.redoStack = [];
    if (this.stack.length > this.maxSize) {
      this.stack.shift();
    }
  }

  undo(): boolean {
    if (this.stack.length === 0) return false;
    const action = this.stack.pop();
    if (!action) return false;
    action.undo();
    this.redoStack.push(action);
    return true;
  }

  redo(): boolean {
    if (this.redoStack.length === 0) return false;
    const action = this.redoStack.pop();
    if (!action) return false;
    action.execute();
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
