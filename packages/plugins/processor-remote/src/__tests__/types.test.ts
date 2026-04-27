import { describe, expect, it } from 'vitest';
import type { JobRequest, RemoteProcessorConfig } from '../index';

describe('Remote processor types', () => {
  it('should define RemoteProcessorConfig', () => {
    const config: RemoteProcessorConfig = {
      endpoint: 'https://api.example.com/audio',
      apiKey: 'test-key',
      pollIntervalMs: 1000,
      timeoutMs: 300000,
    };
    expect(config.endpoint).toBe('https://api.example.com/audio');
  });

  it('should define JobRequest', () => {
    const job: JobRequest = {
      operation: 'cut',
      assets: [{ id: 'a1', url: 'https://example.com/audio.wav', format: 'wav' }],
      timeline: {
        tracks: [
          {
            assetId: 'a1',
            offsetMs: 0,
            volume: 1.0,
            pan: 0,
            muted: false,
            regions: [{ type: 'remove', startMs: 5000, endMs: 10000 }],
          },
        ],
        durationMs: 60000,
      },
      output: { format: 'wav', bitDepth: 16, sampleRate: 44100 },
    };
    expect(job.operation).toBe('cut');
  });
});
