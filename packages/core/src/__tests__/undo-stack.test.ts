import { describe, expect, it } from 'vitest';
import type { UndoAction } from '../undo-stack';
import { UndoStack } from '../undo-stack';

function createAction(desc: string): {
  action: UndoAction;
  execCalled: number;
  undoCalled: number;
} {
  let execCalled = 0;
  let undoCalled = 0;
  const action: UndoAction = {
    id: `action-${desc}`,
    description: desc,
    execute: () => {
      execCalled++;
    },
    undo: () => {
      undoCalled++;
    },
  };
  return {
    action,
    get execCalled() {
      return execCalled;
    },
    get undoCalled() {
      return undoCalled;
    },
  };
}

describe('UndoStack', () => {
  it('should push actions', () => {
    const stack = new UndoStack();
    const { action } = createAction('test');
    stack.push(action);
    expect(stack.getUndoCount()).toBe(1);
    expect(stack.canUndo()).toBe(true);
  });

  it('should undo and call undo callback', () => {
    const stack = new UndoStack();
    const r = createAction('test');
    stack.push(r.action);
    const undoResult = stack.undo();
    expect(undoResult).toBe(true);
    expect(r.undoCalled).toBe(1);
    expect(stack.canUndo()).toBe(false);
    expect(stack.canRedo()).toBe(true);
  });

  it('should redo and call execute callback', () => {
    const stack = new UndoStack();
    const r = createAction('test');
    stack.push(r.action);
    stack.undo();
    const redoResult = stack.redo();
    expect(redoResult).toBe(true);
    expect(r.execCalled).toBe(1);
    expect(stack.canUndo()).toBe(true);
    expect(stack.canRedo()).toBe(false);
  });

  it('should return false for undo when empty', () => {
    const stack = new UndoStack();
    expect(stack.undo()).toBe(false);
  });

  it('should return false for redo when empty', () => {
    const stack = new UndoStack();
    expect(stack.redo()).toBe(false);
  });

  it('should respect maxSize', () => {
    const stack = new UndoStack(3);
    for (let i = 0; i < 5; i++) {
      stack.push(createAction(`action-${i}`).action);
    }
    expect(stack.getUndoCount()).toBe(3);
  });

  it('should clear redo stack on new push', () => {
    const stack = new UndoStack();
    stack.push(createAction('a1').action);
    stack.push(createAction('a2').action);
    stack.undo();
    expect(stack.canRedo()).toBe(true);
    stack.push(createAction('a3').action);
    expect(stack.canRedo()).toBe(false);
  });

  it('should clear all', () => {
    const stack = new UndoStack();
    stack.push(createAction('a1').action);
    stack.push(createAction('a2').action);
    stack.undo();
    stack.clear();
    expect(stack.canUndo()).toBe(false);
    expect(stack.canRedo()).toBe(false);
    expect(stack.getUndoCount()).toBe(0);
    expect(stack.getRedoCount()).toBe(0);
  });

  it('should report correct counts', () => {
    const stack = new UndoStack();
    stack.push(createAction('a1').action);
    stack.push(createAction('a2').action);
    stack.push(createAction('a3').action);
    expect(stack.getUndoCount()).toBe(3);
    expect(stack.getRedoCount()).toBe(0);
    stack.undo();
    expect(stack.getUndoCount()).toBe(2);
    expect(stack.getRedoCount()).toBe(1);
  });
});
