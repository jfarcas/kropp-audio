import { describe, expect, it } from 'vitest';
import { PeakProvider } from '../peak-provider';
import { createMockAudioBuffer } from './test-utils';

describe('PeakProvider', () => {
  it('should compute peaks', () => {
    const provider = new PeakProvider();
    const buffer = createMockAudioBuffer({
      length: 44100,
      sampleRate: 44100,
      channels: 1,
      fill: 0.5,
    });
    const peakData = provider.computePeaks(buffer);

    expect(peakData.peaks).toHaveLength(1);
    expect(peakData.sampleRate).toBe(44100);
    expect(peakData.channels).toBe(1);
    expect(peakData.durationMs).toBe(1000);
  });

  it('should compute peaks with custom samplesPerPeak', () => {
    const provider = new PeakProvider();
    const buffer = createMockAudioBuffer({ length: 44100, sampleRate: 44100, channels: 2 });
    const peakData = provider.computePeaks(buffer, 441);

    expect(peakData.peaks).toHaveLength(2);
    expect(peakData.samplesPerPeak).toBe(441);
    expect(peakData.peaks[0].length).toBe(Math.ceil(44100 / 441));
  });

  it('should find max amplitude in each peak bin', () => {
    const provider = new PeakProvider();
    const buffer = createMockAudioBuffer({ length: 44100, channels: 1, fill: 0.8 });
    const peakData = provider.computePeaks(buffer, 44100);

    expect(peakData.peaks[0][0]).toBeCloseTo(0.8);
  });

  it('should cache peaks', () => {
    const provider = new PeakProvider();
    const buffer = createMockAudioBuffer({ length: 44100, channels: 1 });
    const peakData = provider.computePeaks(buffer);

    provider.setCached('test-key', peakData);
    const cached = provider.getCached('test-key');
    expect(cached).toBe(peakData);
  });

  it('should return undefined for missing cache', () => {
    const provider = new PeakProvider();
    expect(provider.getCached('missing')).toBeUndefined();
  });

  it('should clear cache', () => {
    const provider = new PeakProvider();
    const buffer = createMockAudioBuffer({});
    provider.setCached('key', provider.computePeaks(buffer));
    provider.clearCache();
    expect(provider.getCached('key')).toBeUndefined();
  });

  it('should evict old entries when cache is full', () => {
    const provider = new PeakProvider(2);
    const buffer = createMockAudioBuffer({});

    provider.setCached('key1', provider.computePeaks(buffer));
    provider.setCached('key2', provider.computePeaks(buffer));
    provider.setCached('key3', provider.computePeaks(buffer));

    expect(provider.getCached('key1')).toBeUndefined();
    expect(provider.getCached('key2')).toBeDefined();
    expect(provider.getCached('key3')).toBeDefined();
  });

  it('should getPeaksForRange', () => {
    const provider = new PeakProvider();
    const buffer = createMockAudioBuffer({ length: 44100, channels: 1, fill: 0.5 });
    const peakData = provider.computePeaks(buffer, 128);
    const result = provider.getPeaksForRange(peakData, 0, 1000, 100);

    expect(result).toHaveLength(1);
    expect(result[0].length).toBe(100);
  });

  it('should setPreComputedPeaks', () => {
    const provider = new PeakProvider();
    const buffer = createMockAudioBuffer({ length: 44100, channels: 1 });
    const peaks = [new Float32Array(100).fill(0.5)];

    provider.setPreComputedPeaks('pre', peaks, buffer);
    const cached = provider.getCached('pre');
    expect(cached).toBeDefined();
    expect(cached?.peaks).toBe(peaks);
    expect(cached?.sampleRate).toBe(44100);
  });
});
