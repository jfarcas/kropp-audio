import { describe, expect, it } from 'vitest';
import { Automation } from '../automation';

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
