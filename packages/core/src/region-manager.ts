import { Region } from './region';
import type { RegionType } from './types';

export class RegionManager {
  private regions: Map<string, Region> = new Map();
  private selectedRegionIds: Set<string> = new Set();

  createRegion(startMs: number, endMs: number, type?: RegionType): Region {
    const region = new Region({
      type: type ?? 'selection',
      startMs,
      endMs,
    });
    this.regions.set(region.id, region);
    return region;
  }

  setSelection(startMs: number, endMs: number): Region {
    for (const id of this.selectedRegionIds) {
      this.regions.delete(id);
    }
    this.selectedRegionIds.clear();
    const region = this.createRegion(startMs, endMs, 'selection');
    this.selectedRegionIds.add(region.id);
    return region;
  }

  addSelection(startMs: number, endMs: number): Region {
    const region = this.createRegion(startMs, endMs, 'selection');
    this.selectedRegionIds.add(region.id);
    return region;
  }

  clearSelections(): void {
    for (const id of this.selectedRegionIds) {
      this.regions.delete(id);
    }
    this.selectedRegionIds.clear();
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
    this.regions.delete(id);
    this.selectedRegionIds.delete(id);
  }

  updateRegion(id: string, updates: Partial<Pick<Region, 'startMs' | 'endMs' | 'label'>>): void {
    const region = this.regions.get(id);
    if (!region) return;
    if (updates.startMs !== undefined) region.startMs = updates.startMs;
    if (updates.endMs !== undefined) region.endMs = updates.endMs;
    if (updates.label !== undefined) region.label = updates.label;
  }

  moveRegion(id: string, deltaMs: number): void {
    const region = this.regions.get(id);
    if (!region) return;
    region.startMs += deltaMs;
    region.endMs += deltaMs;
  }

  getSelectedRegionIds(): Set<string> {
    return new Set(this.selectedRegionIds);
  }

  getRegionsMap(): Map<string, Region> {
    return this.regions;
  }
}
