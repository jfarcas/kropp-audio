import { describe, expect, it } from 'vitest';
import { Region } from '../region';

describe('Region', () => {
  it('should create a region with required fields', () => {
    const region = new Region({ type: 'selection', startMs: 1000, endMs: 5000 });
    expect(region.id).toBeDefined();
    expect(region.type).toBe('selection');
    expect(region.startMs).toBe(1000);
    expect(region.endMs).toBe(5000);
  });

  it('should use provided id', () => {
    const region = new Region({ id: 'r1', type: 'marker', startMs: 0, endMs: 1000 });
    expect(region.id).toBe('r1');
  });

  it('should store label', () => {
    const region = new Region({
      type: 'marker',
      startMs: 0,
      endMs: 1000,
      label: 'Chorus',
    });
    expect(region.label).toBe('Chorus');
  });

  it('should calculate durationMs', () => {
    const region = new Region({ type: 'selection', startMs: 1000, endMs: 5000 });
    expect(region.durationMs).toBe(4000);
  });

  it('should check contains', () => {
    const region = new Region({ type: 'selection', startMs: 1000, endMs: 5000 });
    expect(region.contains(3000)).toBe(true);
    expect(region.contains(1000)).toBe(true);
    expect(region.contains(5000)).toBe(true);
    expect(region.contains(999)).toBe(false);
    expect(region.contains(5001)).toBe(false);
  });

  it('should detect overlaps', () => {
    const r1 = new Region({ type: 'selection', startMs: 1000, endMs: 5000 });
    const r2 = new Region({ type: 'selection', startMs: 3000, endMs: 7000 });
    const r3 = new Region({ type: 'selection', startMs: 6000, endMs: 8000 });
    expect(r1.overlaps(r2)).toBe(true);
    expect(r2.overlaps(r1)).toBe(true);
    expect(r1.overlaps(r3)).toBe(false);
  });

  it('should clone region with same values', () => {
    const region = new Region({
      id: 'r1',
      type: 'loop',
      startMs: 2000,
      endMs: 6000,
      label: 'Loop A',
    });
    const cloned = region.clone();
    expect(cloned.id).toBe('r1');
    expect(cloned.type).toBe('loop');
    expect(cloned.startMs).toBe(2000);
    expect(cloned.endMs).toBe(6000);
    expect(cloned.label).toBe('Loop A');
  });
});
