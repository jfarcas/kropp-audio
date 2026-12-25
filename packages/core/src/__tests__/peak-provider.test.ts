import { describe, expect, it, vi } from 'vitest';
import { Clip } from '../clip';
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

  describe('getClipPeaks', () => {
    const SAMPLES_PER_PEAK = 128;
    const PEAKS = 40;

    /** Each peak of the source has a different value: its position, from 1 to 40. */
    function createSource(channels = 1): AudioBuffer {
      const buffer = createMockAudioBuffer({ length: PEAKS * SAMPLES_PER_PEAK, channels });
      for (let ch = 0; ch < channels; ch++) {
        const samples = buffer.getChannelData(ch);
        for (let i = 0; i < samples.length; i++) {
          samples[i] = (ch + 1) * (Math.floor(i / SAMPLES_PER_PEAK) + 1);
        }
      }
      return buffer;
    }

    function segment(firstPeak: number, endPeak: number) {
      return {
        startSample: firstPeak * SAMPLES_PER_PEAK,
        endSample: endPeak * SAMPLES_PER_PEAK,
      };
    }

    it('returns the peaks of the whole source for an uncut clip', () => {
      const source = createSource();
      const provider = new PeakProvider();

      expect(provider.getClipPeaks(new Clip(source))).toEqual(provider.computePeaks(source));
    });

    it('joins the peaks of the segments a clip keeps, in every channel', () => {
      const clip = new Clip(createSource(2), { segments: [segment(2, 4), segment(10, 13)] });

      const { peaks, durationMs, channels } = new PeakProvider().getClipPeaks(clip);

      expect(peaks.map((channel) => Array.from(channel))).toEqual([
        [3, 4, 11, 12, 13],
        [6, 8, 22, 24, 26],
      ]);
      expect(durationMs).toBe(clip.durationMs);
      expect(channels).toBe(2);
    });

    it('does not drift when the cuts fall inside a peak', () => {
      const half = SAMPLES_PER_PEAK / 2;
      const segments = Array.from({ length: 20 }, (_, i) => ({
        startSample: 2 * i * SAMPLES_PER_PEAK,
        endSample: 2 * i * SAMPLES_PER_PEAK + half,
      }));
      const clip = new Clip(createSource(), { segments });

      const [peaks] = new PeakProvider().getClipPeaks(clip).peaks;

      // Two kept halves fit in each peak, so it has the value of the second one
      expect(Array.from(peaks)).toEqual(Array.from({ length: 10 }, (_, i) => 4 * i + 3));
    });

    it('joins the peaks of clips from different sources', () => {
      const clip = Clip.join([
        new Clip(createSource(), { segments: [segment(2, 4)] }),
        new Clip(createSource(2), { segments: [segment(10, 12)] }),
      ]);

      const { peaks, channels } = new PeakProvider().getClipPeaks(clip);

      expect(channels).toBe(2);
      expect(peaks.map((channel) => Array.from(channel))).toEqual([
        [3, 4, 11, 12],
        [3, 4, 22, 24],
      ]);
    });

    it('has no peaks for an empty clip', () => {
      const clip = new Clip(createSource(), { segments: [] });

      expect(new PeakProvider().getClipPeaks(clip).peaks[0]).toHaveLength(0);
    });

    it('reads the source audio only once, whatever the edits are', () => {
      const source = createSource();
      const readSamples = vi.spyOn(source, 'getChannelData');
      const provider = new PeakProvider();
      const clip = new Clip(source);

      provider.getClipPeaks(clip);
      provider.getClipPeaks(clip.removeRanges([{ startMs: 10, endMs: 20 }]));
      provider.getClipPeaks(clip.keepRanges([{ startMs: 30, endMs: 50 }]));

      expect(readSamples).toHaveBeenCalledTimes(1);
    });

    it('returns the same peaks for the same clip until the cache is cleared', () => {
      const provider = new PeakProvider();
      const clip = new Clip(createSource(), { segments: [segment(2, 4)] });

      const peaks = provider.getClipPeaks(clip);
      expect(provider.getClipPeaks(clip)).toBe(peaks);

      provider.clearCache();
      expect(provider.getClipPeaks(clip)).not.toBe(peaks);
    });
  });
});
