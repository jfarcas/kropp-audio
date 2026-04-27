import type { RegionType } from './types';

export class Region {
  readonly id: string;
  type: RegionType;
  startMs: number;
  endMs: number;
  label?: string;

  constructor(options: {
    id?: string;
    type: RegionType;
    startMs: number;
    endMs: number;
    label?: string;
  }) {
    this.id = options.id ?? crypto.randomUUID();
    this.type = options.type;
    this.startMs = options.startMs;
    this.endMs = options.endMs;
    this.label = options.label;
  }

  get durationMs(): number {
    return this.endMs - this.startMs;
  }

  contains(timeMs: number): boolean {
    return timeMs >= this.startMs && timeMs <= this.endMs;
  }

  overlaps(other: Region): boolean {
    return this.startMs < other.endMs && other.startMs < this.endMs;
  }

  clone(): Region {
    return new Region({
      id: this.id,
      type: this.type,
      startMs: this.startMs,
      endMs: this.endMs,
      label: this.label,
    });
  }
}
