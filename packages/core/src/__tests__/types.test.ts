import { describe, expect, it } from 'vitest';
import type {
  KroppAudioEngineOptions,
  ProcessorAdapter,
  RegionData,
  TimeRange,
  TrackConfig,
} from '../index';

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

  it('should define TrackConfig', () => {
    const track: TrackConfig = {
      id: 't1',
      name: 'Voice',
      volume: 1.0,
      pan: 0,
      muted: false,
      solo: false,
    };
    expect(track.volume).toBe(1.0);
  });

  it('should define EngineOptions with defaults', () => {
    const options: KroppAudioEngineOptions = {
      sampleRate: 44100,
      channels: 2,
      maxUndoLevels: 50,
    };
    expect(options.sampleRate).toBe(44100);
  });

  it('should define ProcessorAdapter interface', () => {
    const mockProcessor: ProcessorAdapter = {
      cut: async (req) => ({ trackId: req.trackId, success: true }),
      mix: async () => ({ success: true }),
      export: async () => ({ blob: new Blob(), durationMs: 0, sizeBytes: 0 }),
    };
    expect(mockProcessor).toBeDefined();
  });
});
