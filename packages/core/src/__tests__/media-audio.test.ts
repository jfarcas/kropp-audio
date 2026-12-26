import { describe, expect, it } from 'vitest';
import { Clip } from '../clip';
import { MediaAudio, NotDecodedError } from '../media-audio';
import { type PeakData, PeakProvider } from '../peak-provider';

const SAMPLE_RATE = 1000;

function createMediaAudio(changes: Partial<PeakData> = {}): MediaAudio {
  return new MediaAudio({} as HTMLAudioElement, {
    peaks: [Float32Array.of(0.1, 0.2, 0.3, 0.4)],
    samplesPerPeak: 250,
    durationMs: 1000,
    sampleRate: SAMPLE_RATE,
    channels: 1,
    ...changes,
  });
}

describe('MediaAudio', () => {
  it('takes its length from the peaks', () => {
    const audio = createMediaAudio({ durationMs: 7_800_000, sampleRate: 44100 });

    expect(audio.length).toBe(7800 * 44100);
    expect(new Clip(audio).durationMs).toBe(7_800_000);
  });

  it('accepts one channel of peaks for stereo audio', () => {
    const clip = new Clip(createMediaAudio({ channels: 2 }));

    const { peaks, channels } = new PeakProvider().getClipPeaks(clip);

    expect(peaks).toHaveLength(1);
    expect(channels).toBe(1);
  });

  it.each([
    ['no channels', { peaks: [] }],
    ['an empty channel', { peaks: [new Float32Array()] }],
    ['no duration', { durationMs: 0 }],
    ['an unknown duration', { durationMs: Number.NaN }],
    ['no sample rate', { sampleRate: 0 }],
    ['no samples per peak', { samplesPerPeak: 0 }],
  ])('rejects peaks with %s', (_, changes) => {
    expect(() => createMediaAudio(changes)).toThrow('Invalid peaks');
  });
});

describe('Clip of audio that is not decoded', () => {
  it('has no samples to read', () => {
    const clip = new Clip(createMediaAudio());

    expect(() => clip.sourceBuffer).toThrow(NotDecodedError);
    expect(() => clip.getAudioBuffer()).toThrow(NotDecodedError);
    expect(() => clip.removeRanges([{ startMs: 0, endMs: 500 }]).getAudioBuffer()).toThrow(
      NotDecodedError,
    );
  });

  it('cannot be joined with others', () => {
    const clip = new Clip(createMediaAudio());

    expect(() => Clip.join([clip, clip])).toThrow(NotDecodedError);
  });
});

describe('PeakProvider.getClipPeaks of audio that is not decoded', () => {
  it('returns the peaks it was given', () => {
    const clip = new Clip(createMediaAudio());

    const peakData = new PeakProvider().getClipPeaks(clip);

    expect(peakData.samplesPerPeak).toBe(250);
    expect(Array.from(peakData.peaks[0])).toEqual(Array.from(Float32Array.of(0.1, 0.2, 0.3, 0.4)));
  });

  it('leaves out the ones of the removed audio', () => {
    const clip = new Clip(createMediaAudio()).removeRanges([{ startMs: 250, endMs: 750 }]);

    const { peaks } = new PeakProvider().getClipPeaks(clip);

    expect(Array.from(peaks[0])).toEqual(Array.from(Float32Array.of(0.1, 0.4)));
  });

  it('draws silence where the peaks do not reach the end of the audio', () => {
    const clip = new Clip(createMediaAudio({ durationMs: 1500 }));

    const { peaks } = new PeakProvider().getClipPeaks(clip);

    expect(Array.from(peaks[0].subarray(4))).toEqual([0, 0]);
  });

  it('accepts a number of samples per peak that is not whole', () => {
    const samplesPerPeak = 1000 / 300;
    const peaks = [new Float32Array(300).fill(0.5)];
    const clip = new Clip(createMediaAudio({ peaks, samplesPerPeak }));

    const peakData = new PeakProvider().getClipPeaks(clip);

    expect(peakData.peaks[0].length).toBeGreaterThanOrEqual(300);
    expect(peakData.peaks[0].subarray(0, 300).every((peak) => peak === 0.5)).toBe(true);
  });
});
