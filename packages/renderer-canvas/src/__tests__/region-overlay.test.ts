import { describe, expect, it } from 'vitest';
import { type RegionDrawInfo, RegionOverlay } from '../region-overlay';
import { createMockCanvasContext, findCalls } from './test-utils';

function makeRegion(overrides: Partial<RegionDrawInfo> = {}): RegionDrawInfo {
  return {
    id: 'r1',
    startMs: 1000,
    endMs: 3000,
    isSelected: true,
    type: 'selection',
    ...overrides,
  };
}

describe('RegionOverlay', () => {
  it('should draw a single region', () => {
    const overlay = new RegionOverlay();
    const ctx = createMockCanvasContext();
    overlay.drawRegions(ctx, [makeRegion()], 800, 100, 10000, 0, 100);
    const fills = findCalls(ctx, 'fillRect');
    expect(fills.length).toBeGreaterThan(0);
  });

  it('should skip regions outside viewport', () => {
    const overlay = new RegionOverlay();
    const ctx = createMockCanvasContext();
    const region = makeRegion({ startMs: 90000, endMs: 95000 });
    overlay.drawRegions(ctx, [region], 800, 100, 100000, 0, 100);
    const fills = findCalls(ctx, 'fillRect');
    expect(fills.length).toBe(0);
  });

  it('should draw marker type as thin line', () => {
    const overlay = new RegionOverlay();
    const ctx = createMockCanvasContext();
    const region = makeRegion({ type: 'marker' });
    overlay.drawRegion(ctx, region, 100, 2, 100, false);
    const fills = findCalls(ctx, 'fillRect');
    expect(fills.length).toBe(1);
    expect(fills[0].args[3]).toBe(100);
  });

  it('should draw region with fill, stroke and handles', () => {
    const overlay = new RegionOverlay();
    const ctx = createMockCanvasContext();
    const region = makeRegion();
    overlay.drawRegion(ctx, region, 100, 200, 100, false);
    const fills = findCalls(ctx, 'fillRect');
    const strokes = findCalls(ctx, 'strokeRect');
    expect(fills.length).toBeGreaterThanOrEqual(3);
    expect(strokes.length).toBe(1);
  });

  it('should use multi-select style when isMultiContext is true', () => {
    const overlay = new RegionOverlay({ multiSelectStyle: { fillColor: 'rgba(0,255,0,0.3)' } });
    const ctx = createMockCanvasContext();
    const region = makeRegion();
    overlay.drawRegion(ctx, region, 100, 200, 100, true);
    const fills = findCalls(ctx, 'fillRect');
    expect(fills.length).toBeGreaterThan(0);
  });

  describe('hitTestHandle', () => {
    // zoom=100 means 100px/s = 0.1px/ms
    // region startMs=1000 -> x=100, endMs=3000 -> x=300
    it('should detect left handle', () => {
      const overlay = new RegionOverlay();
      const result = overlay.hitTestHandle(100, 50, [makeRegion()], 800, 100, 10000, 0, 100);
      expect(result).toEqual({ regionId: 'r1', handle: 'left' });
    });

    it('should detect right handle', () => {
      const overlay = new RegionOverlay();
      const result = overlay.hitTestHandle(300, 50, [makeRegion()], 800, 100, 10000, 0, 100);
      expect(result).toEqual({ regionId: 'r1', handle: 'right' });
    });

    it('should detect body', () => {
      const overlay = new RegionOverlay();
      const result = overlay.hitTestHandle(200, 50, [makeRegion()], 800, 100, 10000, 0, 100);
      expect(result).toEqual({ regionId: 'r1', handle: 'body' });
    });

    it('should return null when not hitting any region', () => {
      const overlay = new RegionOverlay();
      const result = overlay.hitTestHandle(500, 50, [makeRegion()], 800, 100, 10000, 0, 100);
      expect(result).toBeNull();
    });

    it('should return null for empty regions', () => {
      const overlay = new RegionOverlay();
      const result = overlay.hitTestHandle(10, 50, [], 800, 100, 10000, 0, 100);
      expect(result).toBeNull();
    });
  });
});
