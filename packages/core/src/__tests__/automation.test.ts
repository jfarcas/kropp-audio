import { describe, expect, it } from 'vitest';
import { Automation, type InterpolationType } from '../automation';

describe('Automation', () => {
  describe('addPoint', () => {
    it('should add a point', () => {
      const auto = new Automation();
      const p = auto.addPoint(1000, 0.5);
      expect(p.timeMs).toBe(1000);
      expect(p.value).toBe(0.5);
      expect(auto.getPoints()).toHaveLength(1);
    });
  });

  describe('removePoint', () => {
    it('should remove a point', () => {
      const auto = new Automation();
      const p = auto.addPoint(1000, 0.5);
      auto.removePoint(p.id);
      expect(auto.getPoints()).toHaveLength(0);
    });
  });

  describe('updatePoint', () => {
    it('should update point value', () => {
      const auto = new Automation();
      const p = auto.addPoint(1000, 0.5);
      auto.updatePoint(p.id, { value: 0.8 });
      expect(auto.getPoints()[0].value).toBe(0.8);
    });

    it('should update point time and re-sort', () => {
      const auto = new Automation();
      const p1 = auto.addPoint(2000, 0.5);
      const p2 = auto.addPoint(1000, 0.3);
      auto.updatePoint(p1.id, { timeMs: 500 });
      const points = auto.getPoints();
      expect(points[0].id).toBe(p1.id);
      expect(points[1].id).toBe(p2.id);
    });
  });

  describe('getPoints', () => {
    it('should return points sorted by time', () => {
      const auto = new Automation();
      auto.addPoint(3000, 0.3);
      auto.addPoint(1000, 0.1);
      auto.addPoint(2000, 0.2);
      const points = auto.getPoints();
      expect(points[0].timeMs).toBe(1000);
      expect(points[1].timeMs).toBe(2000);
      expect(points[2].timeMs).toBe(3000);
    });
  });

  describe('getValueAtTime', () => {
    it('should return 1.0 when no points', () => {
      const auto = new Automation();
      expect(auto.getValueAtTime(500)).toBe(1.0);
    });

    it('should return single point value', () => {
      const auto = new Automation();
      auto.addPoint(1000, 0.7);
      expect(auto.getValueAtTime(500)).toBe(0.7);
      expect(auto.getValueAtTime(1500)).toBe(0.7);
      expect(auto.getValueAtTime(1000)).toBe(0.7);
    });

    it('should linearly interpolate', () => {
      const auto = new Automation();
      auto.addPoint(0, 0);
      auto.addPoint(1000, 1);
      expect(auto.getValueAtTime(500)).toBeCloseTo(0.5, 5);
      expect(auto.getValueAtTime(250)).toBeCloseTo(0.25, 5);
    });

    it('should return first value before first point', () => {
      const auto = new Automation();
      auto.addPoint(1000, 0.2);
      auto.addPoint(2000, 0.8);
      expect(auto.getValueAtTime(500)).toBeCloseTo(0.2, 5);
    });

    it('should return last value after last point', () => {
      const auto = new Automation();
      auto.addPoint(1000, 0.2);
      auto.addPoint(2000, 0.8);
      expect(auto.getValueAtTime(3000)).toBeCloseTo(0.8, 5);
    });

    it('should smooth interpolate', () => {
      const auto = new Automation();
      auto.setInterpolation('smooth');
      auto.addPoint(0, 0);
      auto.addPoint(1000, 1);
      expect(auto.getValueAtTime(500)).toBeCloseTo(0.5, 1);
      expect(auto.getValueAtTime(250)).toBeGreaterThan(0);
      expect(auto.getValueAtTime(250)).toBeLessThan(0.5);
    });

    it('should step interpolate', () => {
      const auto = new Automation();
      auto.setInterpolation('step');
      auto.addPoint(0, 0);
      auto.addPoint(1000, 1);
      expect(auto.getValueAtTime(500)).toBe(0);
      expect(auto.getValueAtTime(999)).toBe(0);
    });
  });

  describe('removeTime', () => {
    const interpolations = ['linear', 'smooth', 'step'] as const;

    function createAutomation(interpolation: InterpolationType): Automation {
      const auto = new Automation();
      auto.setInterpolation(interpolation);
      auto.addPoint(1000, 0.2);
      auto.addPoint(3000, 1);
      auto.addPoint(5000, 0.4);
      return auto;
    }

    /** Compares each kept time, given as [before the cut, after it]. */
    function expectSameValues(actual: Automation, original: Automation, times: [number, number][]) {
      for (const [before, after] of times) {
        const expected = original.getValueAtTime(before);
        expect(actual.getValueAtTime(after), `at ${before}`).toBeCloseTo(expected, 9);
      }
    }

    it.each(interpolations)('keeps the %s curve on the same audio', (interpolation) => {
      const auto = createAutomation(interpolation);

      auto.removeTime([{ startMs: 1500, endMs: 4000 }]);

      expectSameValues(auto, createAutomation(interpolation), [
        [500, 500],
        [1100, 1100],
        [1499, 1499],
        [4001, 1501],
        [4700, 2200],
        [6000, 3500],
      ]);
    });

    it.each(
      interpolations,
    )('keeps the %s curve after cutting it several times', (interpolation) => {
      const auto = createAutomation(interpolation);

      auto.removeTime([
        { startMs: 1200, endMs: 1400 },
        { startMs: 2000, endMs: 2500 },
      ]);
      auto.removeTime([{ startMs: 500, endMs: 1100 }]);

      expectSameValues(auto, createAutomation(interpolation), [
        [400, 400],
        [1150, 550],
        [1450, 650],
        [1900, 1100],
        [2600, 1300],
        [2900, 1600],
        [4000, 2700],
      ]);
    });

    it('keeps the curve of what is left when the start and the end are removed', () => {
      const auto = createAutomation('smooth');

      auto.removeTime([
        { startMs: Number.NEGATIVE_INFINITY, endMs: 2000 },
        { startMs: 4000, endMs: Number.POSITIVE_INFINITY },
      ]);

      expectSameValues(auto, createAutomation('smooth'), [
        [2001, 1],
        [2500, 500],
        [3000, 1000],
        [3999, 1999],
      ]);
      expect(auto.getPoints().map(({ timeMs }) => timeMs)).toEqual([0, 1000, 2000]);
    });

    it('only moves the points when the value does not change in what is removed', () => {
      const auto = new Automation();
      for (const [timeMs, value] of [
        [1000, 1],
        [2000, 0.2],
        [4000, 0.2],
        [5000, 1],
      ]) {
        auto.addPoint(timeMs, value);
      }

      auto.removeTime([
        { startMs: 0, endMs: 500 },
        { startMs: 2500, endMs: 3000 },
        { startMs: 6000, endMs: 7000 },
      ]);

      expect(auto.getPoints().map(({ timeMs }) => timeMs)).toEqual([500, 1500, 3000, 4000]);
    });

    it('keeps both values of a jump at the edges of what is removed', () => {
      const auto = createAutomation('linear');
      auto.removeTime([{ startMs: 2000, endMs: 4000 }]);

      auto.removeTime([{ startMs: 1500, endMs: 2000 }]);
      auto.removeTime([{ startMs: 1500, endMs: 1700 }]);

      expectSameValues(auto, createAutomation('linear'), [
        [1400, 1400],
        [4201, 1501],
        [4800, 2100],
      ]);
    });

    it('returns a function that restores the points', () => {
      const auto = createAutomation('smooth');
      const points = auto.getPoints();
      const values = points.map((point) => ({ ...point }));

      const restore = auto.removeTime([{ startMs: 1500, endMs: 4000 }]);
      restore();

      expect(auto.getPoints()).toEqual(values);
      expect(auto.getPoints()[0]).toBe(points[0]);
    });

    it('does nothing without points', () => {
      const auto = new Automation();
      auto.removeTime([{ startMs: 1500, endMs: 4000 }]);
      expect(auto.getPoints()).toEqual([]);
    });
  });

  describe('clear', () => {
    it('should clear all points', () => {
      const auto = new Automation();
      auto.addPoint(1000, 0.5);
      auto.addPoint(2000, 0.8);
      auto.clear();
      expect(auto.getPoints()).toHaveLength(0);
    });
  });
});
