import { describe, expect, it } from 'vitest';
import { RegionManager } from '../region-manager';

function createManager(): RegionManager {
  return new RegionManager();
}

describe('RegionManager', () => {
  it('should create a region', () => {
    const mgr = createManager();
    const region = mgr.createRegion(1000, 5000);
    expect(region.startMs).toBe(1000);
    expect(region.endMs).toBe(5000);
    expect(region.type).toBe('selection');
    expect(mgr.getRegion(region.id)).toBe(region);
  });

  it('should create a region with specific type', () => {
    const mgr = createManager();
    const region = mgr.createRegion(0, 1000, 'marker');
    expect(region.type).toBe('marker');
  });

  it('should setSelection (clears previous)', () => {
    const mgr = createManager();
    const r1 = mgr.setSelection(1000, 2000);
    const r2 = mgr.setSelection(3000, 4000);
    expect(mgr.getSelectedRegions()).toHaveLength(1);
    expect(mgr.getSelectedRegions()[0].id).toBe(r2.id);
    expect(mgr.getRegion(r1.id)).toBeUndefined();
  });

  it('should addSelection (multi-region)', () => {
    const mgr = createManager();
    const r1 = mgr.addSelection(1000, 2000);
    const r2 = mgr.addSelection(3000, 4000);
    const selected = mgr.getSelectedRegions();
    expect(selected).toHaveLength(2);
    expect(selected[0].id).toBe(r1.id);
    expect(selected[1].id).toBe(r2.id);
  });

  it('should sort selected regions by startMs', () => {
    const mgr = createManager();
    mgr.addSelection(5000, 6000);
    mgr.addSelection(1000, 2000);
    mgr.addSelection(3000, 4000);
    const selected = mgr.getSelectedRegions();
    expect(selected[0].startMs).toBe(1000);
    expect(selected[1].startMs).toBe(3000);
    expect(selected[2].startMs).toBe(5000);
  });

  it('should clearSelections', () => {
    const mgr = createManager();
    mgr.addSelection(1000, 2000);
    mgr.addSelection(3000, 4000);
    expect(mgr.hasSelection()).toBe(true);
    mgr.clearSelections();
    expect(mgr.hasSelection()).toBe(false);
    expect(mgr.getSelectedRegions()).toHaveLength(0);
  });

  it('should report hasSelection correctly', () => {
    const mgr = createManager();
    expect(mgr.hasSelection()).toBe(false);
    mgr.setSelection(0, 1000);
    expect(mgr.hasSelection()).toBe(true);
  });

  it('should getAllRegions', () => {
    const mgr = createManager();
    mgr.createRegion(3000, 4000, 'marker');
    mgr.setSelection(1000, 2000);
    const all = mgr.getAllRegions();
    expect(all).toHaveLength(2);
  });

  it('should removeRegion', () => {
    const mgr = createManager();
    const r = mgr.createRegion(1000, 2000);
    mgr.removeRegion(r.id);
    expect(mgr.getRegion(r.id)).toBeUndefined();
  });

  it('should updateRegion', () => {
    const mgr = createManager();
    const r = mgr.createRegion(1000, 2000);
    mgr.updateRegion(r.id, { startMs: 500, endMs: 3000, label: 'Updated' });
    expect(r.startMs).toBe(500);
    expect(r.endMs).toBe(3000);
    expect(r.label).toBe('Updated');
  });

  it('should moveRegion', () => {
    const mgr = createManager();
    const r = mgr.createRegion(1000, 2000);
    mgr.moveRegion(r.id, 500);
    expect(r.startMs).toBe(1500);
    expect(r.endMs).toBe(2500);
  });

  it('creates a region with a label', () => {
    const mgr = createManager();
    expect(mgr.createRegion(1000, 1000, 'marker', 'Chorus').label).toBe('Chorus');
  });

  it('removes several regions', () => {
    const mgr = createManager();
    const [first, second, third] = [1000, 2000, 3000].map((ms) => mgr.createRegion(ms, ms));
    mgr.removeRegions([first.id, third.id]);
    expect(mgr.getAllRegions()).toEqual([second]);
  });

  it('keeps the changes made after removing time when it is reverted', () => {
    const mgr = createManager();
    const [first, , third] = [1000, 2500, 6000, 9000].map((ms) => mgr.createRegion(ms, ms));
    const restore = mgr.removeTime([{ startMs: 2000, endMs: 3000 }]);
    mgr.createRegion(7000, 7000);
    mgr.moveRegion(third.id, 500);
    mgr.removeRegion(first.id);

    restore();

    expect(mgr.getAllRegions().map(({ startMs }) => startMs)).toEqual([2500, 6500, 8000, 9000]);
  });
});
