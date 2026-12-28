import { describe, expect, it } from 'vitest';
import type { KroppAudioEngineOptions, RegionData, TimeRange } from '../index';

describe('Core types', () => {
  it('should define TimeRange', () => {
    const range: TimeRange = { startMs: 0, endMs: 1000 };
    expect(range.endMs - range.startMs).toBe(1000);
  });

  it('should define RegionData', () => {
    const region: RegionData = {
      id: 'r1',
      type: 'selection',
      startMs: 5000,
      endMs: 15000,
    };
    expect(region.type).toBe('selection');
  });

  it('should define EngineOptions with defaults', () => {
    const options: KroppAudioEngineOptions = {
      sampleRate: 44100,
      maxUndoLevels: 50,
    };
    expect(options.sampleRate).toBe(44100);
  });
});
