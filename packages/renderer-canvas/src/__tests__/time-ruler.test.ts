import { describe, expect, it } from 'vitest';
import { TimeRuler } from '../time-ruler';
import { createMockCanvasContext, findCalls } from './test-utils';

describe('TimeRuler', () => {
  describe('formatTime', () => {
    it('should format 0 ms', () => {
      expect(TimeRuler.formatTime(0)).toBe('00:00.000');
    });

    it('should format seconds and milliseconds', () => {
      expect(TimeRuler.formatTime(5250)).toBe('00:05.250');
    });

    it('should format minutes', () => {
      expect(TimeRuler.formatTime(125000)).toBe('02:05.000');
    });

    it('should format hours', () => {
      expect(TimeRuler.formatTime(3665000)).toBe('1:01:05');
    });

    it('should handle negative values', () => {
      expect(TimeRuler.formatTime(-100)).toBe('00:00.000');
    });
  });

  describe('calculateTickInterval', () => {
    it.each([
      { pixelsPerSecond: 0.3, majorMs: 300000 },
      { pixelsPerSecond: 1, majorMs: 120000 },
      { pixelsPerSecond: 9, majorMs: 10000 },
      { pixelsPerSecond: 20, majorMs: 5000 },
      { pixelsPerSecond: 100, majorMs: 1000 },
      { pixelsPerSecond: 216, majorMs: 500 },
      { pixelsPerSecond: 1000, majorMs: 100 },
    ])('should label every $majorMs ms at $pixelsPerSecond px/s', ({
      pixelsPerSecond,
      majorMs,
    }) => {
      const result = TimeRuler.calculateTickInterval(pixelsPerSecond / 1000);
      expect(result).toEqual({ majorMs, minorMs: majorMs / 10 });
    });

    it('should leave room for the labels at any zoom that fits up to an hour', () => {
      for (let pixelsPerSecond = 0.25; pixelsPerSecond <= 1000; pixelsPerSecond *= 1.1) {
        const { majorMs } = TimeRuler.calculateTickInterval(pixelsPerSecond / 1000);
        expect((majorMs * pixelsPerSecond) / 1000).toBeGreaterThanOrEqual(80);
      }
    });
  });

  describe('draw', () => {
    it('should draw background', () => {
      const ruler = new TimeRuler();
      const ctx = createMockCanvasContext();
      ruler.draw(ctx, 800, 60000, 0, 100);
      const fills = findCalls(ctx, 'fillRect');
      expect(fills.length).toBeGreaterThan(0);
    });

    it('should skip drawing with zero duration', () => {
      const ruler = new TimeRuler();
      const ctx = createMockCanvasContext();
      ruler.draw(ctx, 800, 0, 0, 100);
      const fills = findCalls(ctx, 'fillRect');
      expect(fills.length).toBe(1);
    });

    it('should draw tick marks', () => {
      const ruler = new TimeRuler();
      const ctx = createMockCanvasContext();
      ruler.draw(ctx, 800, 60000, 0, 100);
      const strokeCalls = findCalls(ctx, 'stroke');
      expect(strokeCalls.length).toBeGreaterThan(0);
    });

    it('should draw time labels', () => {
      const ruler = new TimeRuler();
      const ctx = createMockCanvasContext();
      ruler.draw(ctx, 800, 60000, 0, 100);
      const textCalls = findCalls(ctx, 'fillText');
      expect(textCalls.length).toBeGreaterThan(0);
    });

    it('should use custom options', () => {
      const ruler = new TimeRuler({ height: 40, backgroundColor: '#000000' });
      const ctx = createMockCanvasContext();
      ruler.draw(ctx, 800, 60000, 0, 100);
      const styleCalls = findCalls(ctx, 'fillStyle');
      expect(styleCalls.length).toBeGreaterThan(0);
    });
  });
});
