import { describe, expect, it } from 'vitest';
import { Clip } from '../clip';
import { createMockAudioBuffer } from './test-utils';

describe('Clip', () => {
  it('should create a clip from AudioBuffer', () => {
    const buffer = createMockAudioBuffer({ length: 44100, sampleRate: 44100, channels: 1 });
    const clip = new Clip(buffer);
    expect(clip.sampleRate).toBe(44100);
    expect(clip.channels).toBe(1);
    expect(clip.numberOfSamples).toBe(44100);
    expect(clip.getAudioBuffer()).toBe(buffer);
  });

  it('should use provided id', () => {
    const buffer = createMockAudioBuffer({});
    const clip = new Clip(buffer, { id: 'custom-id' });
    expect(clip.id).toBe('custom-id');
  });

  it('should generate id if not provided', () => {
    const buffer = createMockAudioBuffer({});
    const clip = new Clip(buffer);
    expect(clip.id).toBeDefined();
    expect(clip.id.length).toBeGreaterThan(0);
  });

  it('should calculate durationMs', () => {
    const buffer = createMockAudioBuffer({ length: 44100, sampleRate: 44100 });
    const clip = new Clip(buffer);
    expect(clip.durationMs).toBe(1000);
  });

  it('should manage offsetMs', () => {
    const buffer = createMockAudioBuffer({});
    const clip = new Clip(buffer, { offsetMs: 500 });
    expect(clip.getOffsetMs()).toBe(500);
    clip.setOffsetMs(1000);
    expect(clip.getOffsetMs()).toBe(1000);
  });

  it('should default offsetMs to 0', () => {
    const buffer = createMockAudioBuffer({});
    const clip = new Clip(buffer);
    expect(clip.getOffsetMs()).toBe(0);
  });

  describe('segments', () => {
    const SECOND = 1000;

    function createSeconds(seconds: number): Clip {
      return new Clip(createMockAudioBuffer({ length: seconds * SECOND, sampleRate: SECOND }));
    }

    function segmentsOf(clip: Clip): [number, number][] {
      return clip.segments.map((s) => [s.startSample, s.endSample]);
    }

    it('should keep the whole source by default', () => {
      expect(segmentsOf(createSeconds(4))).toEqual([[0, 4000]]);
    });

    it('should remove a range from the middle', () => {
      const clip = createSeconds(4).removeRanges([{ startMs: 1000, endMs: 3000 }]);
      expect(segmentsOf(clip)).toEqual([
        [0, 1000],
        [3000, 4000],
      ]);
      expect(clip.durationMs).toBe(2000);
      expect(clip.numberOfSamples).toBe(2000);
    });

    it('should merge overlapping ranges when removing', () => {
      const clip = createSeconds(4).removeRanges([
        { startMs: 0, endMs: 3000 },
        { startMs: 1000, endMs: 2000 },
      ]);
      expect(segmentsOf(clip)).toEqual([[3000, 4000]]);
    });

    it('should merge overlapping ranges when keeping', () => {
      const clip = createSeconds(4).keepRanges([
        { startMs: 1000, endMs: 3000 },
        { startMs: 0, endMs: 2000 },
      ]);
      expect(segmentsOf(clip)).toEqual([[0, 3000]]);
    });

    it('should limit ranges to the clip', () => {
      const clip = createSeconds(4);
      expect(segmentsOf(clip.keepRanges([{ startMs: -500, endMs: 9000 }]))).toEqual([[0, 4000]]);
      expect(segmentsOf(clip.removeRanges([{ startMs: 3000, endMs: 9000 }]))).toEqual([[0, 3000]]);
      expect(segmentsOf(clip.removeRanges([{ startMs: 5000, endMs: 9000 }]))).toEqual([[0, 4000]]);
    });

    it('should ignore ranges that end before they start', () => {
      const clip = createSeconds(4);
      expect(clip.keepRanges([{ startMs: 3000, endMs: 1000 }]).isEmpty).toBe(true);
      expect(clip.removeRanges([{ startMs: 3000, endMs: 1000 }]).durationMs).toBe(4000);
    });

    it('should be empty after removing everything', () => {
      const clip = createSeconds(4).removeRanges([{ startMs: 0, endMs: 4000 }]);
      expect(clip.isEmpty).toBe(true);
      expect(clip.durationMs).toBe(0);
      expect(segmentsOf(clip)).toEqual([]);
      expect(() => clip.getAudioBuffer()).toThrow('Clip is empty');
    });

    it('should resolve ranges against the already edited clip', () => {
      const clip = createSeconds(6)
        .removeRanges([{ startMs: 1000, endMs: 3000 }])
        .removeRanges([{ startMs: 500, endMs: 1500 }]);
      expect(segmentsOf(clip)).toEqual([
        [0, 500],
        [3500, 6000],
      ]);
    });

    it('should keep the original clip and share its source', () => {
      const clip = createSeconds(4);
      clip.setOffsetMs(700);
      const edited = clip.removeRanges([{ startMs: 0, endMs: 1000 }]);
      expect(clip.durationMs).toBe(4000);
      expect(edited.getOffsetMs()).toBe(700);
      expect(edited.keepRanges([]).isEmpty).toBe(true);
      expect(clip.keepRanges([{ startMs: 0, endMs: 4000 }]).getAudioBuffer()).toBe(
        clip.getAudioBuffer(),
      );
    });

    it('should not lose samples to millisecond rounding', () => {
      const clip = new Clip(createMockAudioBuffer({ length: 44101, sampleRate: 44100 }));
      const splitMs = 333.333;
      const before = clip.keepRanges([{ startMs: 0, endMs: splitMs }]);
      const after = clip.keepRanges([{ startMs: splitMs, endMs: clip.durationMs }]);
      expect(before.numberOfSamples + after.numberOfSamples).toBe(44101);
    });
  });
});
