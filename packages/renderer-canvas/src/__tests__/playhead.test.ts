import { describe, expect, it } from 'vitest';
import { Playhead } from '../playhead';
import { createMockCanvasContext, findCalls } from './test-utils';

describe('Playhead', () => {
  it('should draw the playhead line', () => {
    const playhead = new Playhead();
    const ctx = createMockCanvasContext();
    playhead.draw(ctx, 100, 200);
    const fills = findCalls(ctx, 'fillRect');
    expect(fills.length).toBeGreaterThanOrEqual(1);
    expect(fills[0].args[3]).toBe(200);
  });

  it('should draw the head triangle by default', () => {
    const playhead = new Playhead();
    const ctx = createMockCanvasContext();
    playhead.draw(ctx, 100, 200);
    const beginPathCalls = findCalls(ctx, 'beginPath');
    expect(beginPathCalls.length).toBeGreaterThanOrEqual(1);
  });

  it('should skip head triangle when showHead is false', () => {
    const playhead = new Playhead({ showHead: false });
    const ctx = createMockCanvasContext();
    playhead.draw(ctx, 100, 200);
    const beginPathCalls = findCalls(ctx, 'beginPath');
    expect(beginPathCalls.length).toBe(0);
  });

  it('should use custom color', () => {
    const playhead = new Playhead({ color: '#00ff00' });
    const ctx = createMockCanvasContext();
    playhead.draw(ctx, 50, 100);
    const styleCalls = findCalls(ctx, 'fillStyle');
    expect(styleCalls.length).toBeGreaterThan(0);
  });

  it('should use custom width', () => {
    const playhead = new Playhead({ width: 4 });
    const ctx = createMockCanvasContext();
    playhead.draw(ctx, 100, 200);
    const fills = findCalls(ctx, 'fillRect');
    expect(fills[0].args[2]).toBe(4);
  });
});
