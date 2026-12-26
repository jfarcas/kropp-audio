import { type Interval, mergeIntervals } from './merge-intervals';
import { Region } from './region';
import type { RegionType, TimeRange } from './types';
import type { ApplyEdit } from './undo-stack';

export class RegionManager {
  private regions: Map<string, Region> = new Map();
  private selectedRegionIds: Set<string> = new Set();
  private onSelectionChange?: (region: Region | null) => void;
  private onChange?: () => void;
  private applyEdit: ApplyEdit;

  /**
   * `onSelectionChange` gets the region that changed, or null when nothing is selected. `onChange`
   * is called when any region changes, selected or not. Without `applyEdit`, the changes are not
   * added to any history. The ones of the selections never are.
   */
  constructor(
    onSelectionChange?: (region: Region | null) => void,
    onChange?: () => void,
    applyEdit: ApplyEdit = (_description, execute) => execute(),
  ) {
    this.onSelectionChange = onSelectionChange;
    this.onChange = onChange;
    this.applyEdit = applyEdit;
  }

  createRegion(startMs: number, endMs: number, type?: RegionType, label?: string): Region {
    const region = new Region({ type: type ?? 'selection', startMs, endMs, label });
    this.edit(
      'add-region',
      () => this.regions.set(region.id, region),
      () => this.regions.delete(region.id),
    );
    return region;
  }

  private edit(
    description: string,
    execute: () => void,
    undo: () => void,
    mergeKey?: string,
  ): void {
    const withNotice = (change: () => void) => () => {
      change();
      this.onChange?.();
    };
    this.applyEdit(description, withNotice(execute), withNotice(undo), mergeKey);
  }

  private insertRegion(startMs: number, endMs: number, type: RegionType): Region {
    const region = new Region({ type, startMs, endMs });
    this.regions.set(region.id, region);
    return region;
  }

  setSelection(startMs: number, endMs: number): Region {
    for (const id of this.selectedRegionIds) {
      this.regions.delete(id);
    }
    this.selectedRegionIds.clear();
    return this.addSelection(startMs, endMs);
  }

  addSelection(startMs: number, endMs: number): Region {
    const region = this.insertRegion(startMs, endMs, 'selection');
    this.selectedRegionIds.add(region.id);
    this.onSelectionChange?.(region);
    this.onChange?.();
    return region;
  }

  clearSelections(): void {
    if (!this.hasSelection()) return;
    for (const id of this.selectedRegionIds) {
      this.regions.delete(id);
    }
    this.selectedRegionIds.clear();
    this.onSelectionChange?.(null);
    this.onChange?.();
  }

  getSelectedRegions(): Region[] {
    const result: Region[] = [];
    for (const id of this.selectedRegionIds) {
      const region = this.regions.get(id);
      if (region) {
        result.push(region);
      }
    }
    return result.sort((a, b) => a.startMs - b.startMs);
  }

  hasSelection(): boolean {
    return this.selectedRegionIds.size > 0;
  }

  getRegion(id: string): Region | undefined {
    return this.regions.get(id);
  }

  getAllRegions(): Region[] {
    return Array.from(this.regions.values()).sort((a, b) => a.startMs - b.startMs);
  }

  removeRegion(id: string): void {
    this.removeRegions([id]);
  }

  /** Removes all of them in one step of the history. */
  removeRegions(ids: readonly string[]): void {
    const removed = this.getAllRegions().filter(({ id }) => ids.includes(id));
    const selected = removed.filter(({ id }) => this.selectedRegionIds.has(id));
    const unselected = removed.filter(({ id }) => !this.selectedRegionIds.has(id));

    if (unselected.length > 0) {
      this.edit(
        'remove-region',
        () => {
          for (const { id } of unselected) this.regions.delete(id);
        },
        () => {
          for (const region of unselected) this.regions.set(region.id, region);
        },
      );
    }
    if (selected.length > 0) {
      for (const { id } of selected) {
        this.regions.delete(id);
        this.selectedRegionIds.delete(id);
      }
      this.onSelectionChange?.(this.getSelectedRegions().at(-1) ?? null);
      this.onChange?.();
    }
  }

  updateRegion(id: string, updates: Partial<Pick<Region, 'startMs' | 'endMs' | 'label'>>): void {
    const region = this.regions.get(id);
    if (!region) return;
    const previous = { startMs: region.startMs, endMs: region.endMs, label: region.label };
    const { startMs = previous.startMs, endMs = previous.endMs, label = previous.label } = updates;
    const updated = { startMs, endMs, label };

    if (this.selectedRegionIds.has(id)) {
      Object.assign(region, updated);
      this.onSelectionChange?.(region);
      this.onChange?.();
      return;
    }
    if (startMs === previous.startMs && endMs === previous.endMs && label === previous.label) {
      return;
    }
    this.edit(
      'update-region',
      () => Object.assign(region, updated),
      () => Object.assign(region, previous),
      `${id}:${Object.keys(updates).join()}`,
    );
  }

  moveRegion(id: string, deltaMs: number): void {
    const region = this.regions.get(id);
    if (!region) return;
    this.updateRegion(id, { startMs: region.startMs + deltaMs, endMs: region.endMs + deltaMs });
  }

  /** Adds copies of the regions of another manager, except its selections. Does not notify. */
  copyFrom(source: RegionManager): void {
    for (const { type, startMs, endMs, label } of source.getUnselectedRegions()) {
      const region = this.insertRegion(startMs, endMs, type);
      region.label = label;
    }
  }

  /**
   * Keeps the regions on the same audio when those ranges of the clip are removed. The ones whose
   * audio is all removed disappear, and the selections do not change. Returns a function that
   * reverts it and respects the changes made in between.
   */
  removeTime(ranges: readonly TimeRange[]): () => void {
    const removed = mergeIntervals(ranges.map((r) => [r.startMs, r.endMs]));
    const moved = this.getUnselectedRegions().map((region) => {
      const { startMs, endMs } = region;
      const isKept = !removed.some((interval) => isWithin(region, interval));
      if (isKept) {
        region.startMs = toTimeWithout(removed, startMs);
        region.endMs = toTimeWithout(removed, endMs);
      } else {
        this.regions.delete(region.id);
      }
      return {
        region,
        isKept,
        before: { startMs, endMs },
        after: { startMs: region.startMs, endMs: region.endMs },
      };
    });
    if (moved.length > 0) this.onChange?.();

    return () => {
      const pending = new Set(this.getUnselectedRegions());
      for (const { region, isKept, before, after } of moved) {
        if (!isKept) this.regions.set(region.id, region);
        const isUnchanged = region.startMs === after.startMs && region.endMs === after.endMs;
        if (!isUnchanged) continue;
        Object.assign(region, before);
        pending.delete(region);
      }
      for (const region of pending) {
        region.startMs = toTimeWith(removed, region.startMs);
        region.endMs = toTimeWith(removed, region.endMs);
      }
      this.onChange?.();
    };
  }

  private getUnselectedRegions(): Region[] {
    return this.getAllRegions().filter(({ id }) => !this.selectedRegionIds.has(id));
  }

  getSelectedRegionIds(): Set<string> {
    return new Set(this.selectedRegionIds);
  }

  getRegionsMap(): Map<string, Region> {
    return this.regions;
  }
}

/** A point at the edge of the interval is not within it. */
function isWithin({ startMs, endMs }: Region, [start, end]: Interval): boolean {
  if (startMs === endMs) return startMs > start && startMs < end;
  return startMs >= start && endMs <= end;
}

/** Converts a time of the clip to the one it has without the removed intervals. */
function toTimeWithout(removed: readonly Interval[], timeMs: number): number {
  return removed.reduce(
    (result, [start, end]) => result - Math.max(0, Math.min(timeMs, end) - Math.max(0, start)),
    timeMs,
  );
}

/** The inverse of `toTimeWithout`. */
function toTimeWith(removed: readonly Interval[], timeMs: number): number {
  return removed.reduce(
    (result, [start, end]) =>
      result > start && Number.isFinite(end) ? result + end - Math.max(0, start) : result,
    timeMs,
  );
}
