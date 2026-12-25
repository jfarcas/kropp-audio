import { Region } from './region';
import type { RegionType } from './types';

export class RegionManager {
  private regions: Map<string, Region> = new Map();
  private selectedRegionIds: Set<string> = new Set();
  private onSelectionChange?: (region: Region | null) => void;
  private onChange?: () => void;

  /**
   * `onSelectionChange` gets the region that changed, or null when nothing is selected. `onChange`
   * is called when any region changes, selected or not.
   */
  constructor(onSelectionChange?: (region: Region | null) => void, onChange?: () => void) {
    this.onSelectionChange = onSelectionChange;
    this.onChange = onChange;
  }

  createRegion(startMs: number, endMs: number, type?: RegionType): Region {
    const region = this.insertRegion(startMs, endMs, type ?? 'selection');
    this.onChange?.();
    return region;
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
    if (!this.regions.delete(id)) return;
    if (this.selectedRegionIds.delete(id)) {
      this.onSelectionChange?.(this.getSelectedRegions().at(-1) ?? null);
    }
    this.onChange?.();
  }

  updateRegion(id: string, updates: Partial<Pick<Region, 'startMs' | 'endMs' | 'label'>>): void {
    const region = this.regions.get(id);
    if (!region) return;
    if (updates.startMs !== undefined) region.startMs = updates.startMs;
    if (updates.endMs !== undefined) region.endMs = updates.endMs;
    if (updates.label !== undefined) region.label = updates.label;
    if (this.selectedRegionIds.has(id)) this.onSelectionChange?.(region);
    this.onChange?.();
  }

  moveRegion(id: string, deltaMs: number): void {
    const region = this.regions.get(id);
    if (!region) return;
    region.startMs += deltaMs;
    region.endMs += deltaMs;
    if (this.selectedRegionIds.has(id)) this.onSelectionChange?.(region);
    this.onChange?.();
  }

  getSelectedRegionIds(): Set<string> {
    return new Set(this.selectedRegionIds);
  }

  getRegionsMap(): Map<string, Region> {
    return this.regions;
  }
}
