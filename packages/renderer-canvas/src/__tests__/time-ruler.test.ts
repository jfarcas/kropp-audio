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
    it('should return major 10s at very low zoom', () => {
      const result = TimeRuler.calculateTickInterval(0.001);
      expect(result.majorMs).toBe(10000);
      expect(result.minorMs).toBe(1000);
    });

    it('should return major 1s at medium zoom', () => {
      const result = TimeRuler.calculateTickInterval(0.02);
      expect(result.majorMs).toBe(1000);
      expect(result.minorMs).toBe(100);
    });

    it('should return major 500ms at moderate zoom', () => {
      const result = TimeRuler.calculateTickInterval(0.1);
      expect(result.majorMs).toBe(500);
      expect(result.minorMs).toBe(100);
    });

    it('should return major 100ms at high zoom', () => {
      const result = TimeRuler.calculateTickInterval(0.3);
      expect(result.majorMs).toBe(100);
      expect(result.minorMs).toBe(10);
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
