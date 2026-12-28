import { describe, expect, it } from 'vitest';
import { Clip } from '../clip';
import { EventBus } from '../event-bus';
import { Track } from '../track';
import { createMockAudioBuffer } from './test-utils';

function createTrack(options?: { name?: string }): Track {
  const bus = new EventBus();
  return new Track('test-track', bus, options);
}

describe('Track', () => {
  describe('config', () => {
    it('should set and get name', () => {
      const track = createTrack({ name: 'Voice' });
      expect(track.name).toBe('Voice');
      track.name = 'Guitar';
      expect(track.name).toBe('Guitar');
    });

    it('should clamp volume to 0-2', () => {
      const track = createTrack();
      track.volume = 1.5;
      expect(track.volume).toBe(1.5);
      track.volume = -1;
      expect(track.volume).toBe(0);
      track.volume = 5;
      expect(track.volume).toBe(2);
    });

    it('should clamp pan to -1 to 1', () => {
      const track = createTrack();
      track.pan = 0.5;
      expect(track.pan).toBe(0.5);
      track.pan = -2;
      expect(track.pan).toBe(-1);
      track.pan = 2;
      expect(track.pan).toBe(1);
    });

    it('should handle muted and solo', () => {
      const track = createTrack();
      expect(track.muted).toBe(false);
      expect(track.solo).toBe(false);
      track.muted = true;
      track.solo = true;
      expect(track.muted).toBe(true);
      expect(track.solo).toBe(true);
    });

    it('should handle color', () => {
      const track = createTrack();
      expect(track.color).toBeUndefined();
    });
  });

  describe('clip management', () => {
    it('should set and get clip', () => {
      const track = createTrack();
      const buffer = createMockAudioBuffer({});
      const clip = new Clip(buffer);
      expect(track.hasClip()).toBe(false);
      track.setClip(clip);
      expect(track.hasClip()).toBe(true);
      expect(track.getClip()).toBe(clip);
    });

    it('should remove clip', () => {
      const track = createTrack();
      track.setClip(new Clip(createMockAudioBuffer({})));
      track.removeClip();
      expect(track.hasClip()).toBe(false);
    });

    it('should return durationMs from clip', () => {
      const track = createTrack();
      expect(track.durationMs).toBe(0);
      const buffer = createMockAudioBuffer({ length: 44100, sampleRate: 44100 });
      track.setClip(new Clip(buffer));
      expect(track.durationMs).toBe(1000);
    });
  });

  describe('selection', () => {
    it('should set and get selection', () => {
      const track = createTrack();
      track.setSelection(1000, 2000);
      const selected = track.getSelectedRegions();
      expect(selected).toHaveLength(1);
      expect(selected[0].startMs).toBe(1000);
      expect(selected[0].endMs).toBe(2000);
    });

    it('should add multiple selections', () => {
      const track = createTrack();
      track.addSelection(1000, 2000);
      track.addSelection(3000, 4000);
      expect(track.getSelectedRegions()).toHaveLength(2);
    });

    it('should clear selections', () => {
      const track = createTrack();
      track.addSelection(1000, 2000);
      track.clearSelections();
      expect(track.getSelectedRegions()).toHaveLength(0);
    });
  });

  describe('edit operations', () => {
    it('should cut removing selected region', () => {
      const track = createTrack();
      const buffer = createMockAudioBuffer({ length: 44100, sampleRate: 44100, fill: 0.5 });
      track.setClip(new Clip(buffer));
      track.setSelection(250, 750);
      const result = track.cut();
      expect(result).toHaveLength(1);
      expect(track.hasClip()).toBe(true);
    });

    it('should cut with multiple selections', () => {
      const track = createTrack();
      const buffer = createMockAudioBuffer({ length: 44100, sampleRate: 44100, fill: 0.5 });
      track.setClip(new Clip(buffer));
      track.addSelection(100, 200);
      track.addSelection(700, 900);
      const result = track.cut();
      expect(result).toHaveLength(1);
    });

    it('should return empty when cutting with no clip', () => {
      const track = createTrack();
      const result = track.cut();
      expect(result).toHaveLength(0);
    });

    it('should return empty when cutting with no selection', () => {
      const track = createTrack();
      track.setClip(new Clip(createMockAudioBuffer({})));
      const result = track.cut();
      expect(result).toHaveLength(0);
    });

    it('should trim keeping only selected region', () => {
      const track = createTrack();
      const buffer = createMockAudioBuffer({ length: 44100, sampleRate: 44100, fill: 0.5 });
      track.setClip(new Clip(buffer));
      track.setSelection(250, 750);
      const result = track.trim();
      expect(result).toBeDefined();
      const expectedLength = Math.floor(0.5 * 44100);
      expect(result.numberOfSamples).toBe(expectedLength);
    });

    it('should throw when trimming with no clip', () => {
      const track = createTrack();
      expect(() => track.trim()).toThrow('No clip loaded');
    });

    it('should throw when trimming with no selection', () => {
      const track = createTrack();
      track.setClip(new Clip(createMockAudioBuffer({})));
      expect(() => track.trim()).toThrow('No selection');
    });

    it('should split at position', () => {
      const track = createTrack();
      const buffer = createMockAudioBuffer({ length: 44100, sampleRate: 44100, fill: 0.5 });
      track.setClip(new Clip(buffer));
      const [clip1, clip2] = track.split(500);
      expect(clip1.numberOfSamples).toBe(Math.floor(0.5 * 44100));
      expect(clip2.numberOfSamples).toBe(44100 - Math.floor(0.5 * 44100));
    });

    it('should place the second half where the first one ends', () => {
      const track = createTrack();
      track.setClip(new Clip(createMockAudioBuffer({ length: 44100 }), { offsetMs: 2000 }));
      const [first, second] = track.split(500);
      expect(first.getOffsetMs()).toBe(2000);
      expect(second.getOffsetMs()).toBe(2500);
    });

    it('should throw when the split point leaves an empty half', () => {
      const track = createTrack();
      track.setClip(new Clip(createMockAudioBuffer({ length: 44100 })));
      expect(() => track.split(0)).toThrow('Split point is outside the clip');
      expect(() => track.split(1000)).toThrow('Split point is outside the clip');
    });

    it('should cut overlapping selections once', () => {
      const track = createTrack();
      track.setClip(new Clip(createMockAudioBuffer({ length: 4 * 44100 })));
      track.addSelection(0, 3000);
      track.addSelection(1000, 2000);
      track.cut();
      expect(track.durationMs).toBe(1000);
    });

    it('should trim overlapping selections once', () => {
      const track = createTrack();
      track.setClip(new Clip(createMockAudioBuffer({ length: 4 * 44100 })));
      track.addSelection(0, 2000);
      track.addSelection(1000, 3000);
      track.trim();
      expect(track.durationMs).toBe(3000);
    });

    it('should leave an empty clip when cutting everything', () => {
      const track = createTrack();
      track.setClip(new Clip(createMockAudioBuffer({ length: 44100 })));
      track.setSelection(0, 1000);
      const [clip] = track.cut();
      expect(clip.isEmpty).toBe(true);
      expect(track.getClip()).toBe(clip);
      expect(track.getSelectedRegions()).toHaveLength(0);
    });

    it('should not edit the clip when the selection contains no audio', () => {
      const track = createTrack();
      const clip = new Clip(createMockAudioBuffer({ length: 44100 }));
      track.setClip(clip);
      track.setSelection(5000, 6000);
      expect(track.cut()).toEqual([]);
      expect(() => track.trim()).toThrow('Selection contains no audio');
      expect(track.getClip()).toBe(clip);
    });

    it('should throw when splitting with no clip', () => {
      const track = createTrack();
      expect(() => track.split(500)).toThrow('No clip loaded');
    });
  });

  describe('fade', () => {
    it('should set and get fade in', () => {
      const track = createTrack();
      expect(track.fadeInMs).toBe(0);
      track.setFadeIn(500, 'exponential');
      expect(track.fadeInMs).toBe(500);
      expect(track.fadeInCurve).toBe('exponential');
    });

    it('should set and get fade out', () => {
      const track = createTrack();
      expect(track.fadeOutMs).toBe(0);
      track.setFadeOut(300, 's-curve');
      expect(track.fadeOutMs).toBe(300);
      expect(track.fadeOutCurve).toBe('s-curve');
    });

    it('should default to linear curve', () => {
      const track = createTrack();
      track.setFadeIn(100);
      expect(track.fadeInCurve).toBe('linear');
    });
  });

  describe('effects chain', () => {
    it('should have an effects chain', () => {
      const track = createTrack();
      expect(track.effects).toBeDefined();
      expect(track.effects.getAllEffects()).toHaveLength(0);
    });

    it('should add effect via convenience method', () => {
      const track = createTrack();
      const fx = track.addEffect('gain', { amount: 0.5 });
      expect(fx.type).toBe('gain');
      expect(fx.params.amount).toBe(0.5);
      expect(track.effects.getAllEffects()).toHaveLength(1);
    });

    it('should remove effect via convenience method', () => {
      const track = createTrack();
      const fx = track.addEffect('gain');
      track.removeEffect(fx.id);
      expect(track.effects.getAllEffects()).toHaveLength(0);
    });
  });

  describe('automation', () => {
    it('should have volume automation', () => {
      const track = createTrack();
      expect(track.volumeAutomationPoints).toBeDefined();
      track.addVolumePoint(1000, 0.5);
      track.addVolumePoint(2000, 1.0);
      expect(track.volumeAutomationPoints.getPoints()).toHaveLength(2);
    });

    it('should have pan automation', () => {
      const track = createTrack();
      expect(track.panAutomationPoints).toBeDefined();
      track.addPanPoint(500, -0.5);
      track.addPanPoint(1500, 0.5);
      expect(track.panAutomationPoints.getPoints()).toHaveLength(2);
    });
  });

  describe('getEdit', () => {
    const SAMPLE_RATE = 44100;
    const NO_FADES = {
      fadeInMs: 0,
      fadeInCurve: 'linear',
      fadeOutMs: 0,
      fadeOutCurve: 'linear',
    };

    function createClip(seconds: number): Clip {
      const length = seconds * SAMPLE_RATE;
      return new Clip(createMockAudioBuffer({ length, sampleRate: SAMPLE_RATE }));
    }

    function createTrackWith(clip: Clip): Track {
      const track = createTrack();
      track.setClip(clip);
      return track;
    }

    function cut(track: Track, startMs: number, endMs: number): void {
      track.setSelection(startMs, endMs);
      track.cut();
    }

    it('describes audio without cuts as a single segment', () => {
      expect(createTrackWith(createClip(10)).getEdit()).toEqual({
        sourceDurationMs: 10_000,
        segments: [{ startMs: 0, endMs: 10_000 }],
        fades: NO_FADES,
        rangeFades: [],
      });
    });

    it('describes what is kept, in the time of the original audio', () => {
      const track = createTrackWith(createClip(10));
      track.addSelection(1000, 2000);
      track.addSelection(5000, 6500);
      track.trim();

      expect(track.getEdit()).toMatchObject({
        sourceDurationMs: 10_000,
        segments: [
          { startMs: 1000, endMs: 2000 },
          { startMs: 5000, endMs: 6500 },
        ],
      });
    });

    it('stays in the original time after several cuts, one on top of another', () => {
      const track = createTrackWith(createClip(10));
      cut(track, 1000, 3000);
      cut(track, 500, 2000);

      expect(track.getEdit().segments).toEqual([
        { startMs: 0, endMs: 500 },
        { startMs: 4000, endMs: 10_000 },
      ]);
    });

    it('describes joined files without cuts as a single segment', () => {
      const track = createTrackWith(Clip.join([createClip(2), createClip(3)]));

      expect(track.getEdit()).toMatchObject({
        sourceDurationMs: 5000,
        segments: [{ startMs: 0, endMs: 5000 }],
      });
    });

    it('describes a cut that goes from one joined file to the next', () => {
      const track = createTrackWith(Clip.join([createClip(2), createClip(3)]));
      cut(track, 1500, 2500);

      expect(track.getEdit().segments).toEqual([
        { startMs: 0, endMs: 1500 },
        { startMs: 2500, endMs: 5000 },
      ]);
    });

    it.each([
      { file: 'first', range: [0, 2000], kept: [[2000, 9000]] },
      {
        file: 'middle',
        range: [2000, 5000],
        kept: [
          [0, 2000],
          [5000, 9000],
        ],
      },
      { file: 'last', range: [5000, 9000], kept: [[0, 5000]] },
    ])('keeps the original time when the $file joined file is cut out', ({ range, kept }) => {
      const track = createTrackWith(Clip.join([createClip(2), createClip(3), createClip(4)]));
      cut(track, range[0], range[1]);

      expect(track.getEdit()).toMatchObject({
        sourceDurationMs: 9000,
        segments: kept.map(([startMs, endMs]) => ({ startMs, endMs })),
      });
    });

    it('tells apart two joins of the same audio', () => {
      const clip = createClip(2);
      const track = createTrackWith(Clip.join([clip, clip]));
      cut(track, 0, 2000);

      expect(track.getEdit().segments).toEqual([{ startMs: 2000, endMs: 4000 }]);
    });

    it('describes each half of a split in the original time', () => {
      const track = createTrackWith(createClip(10));
      cut(track, 0, 1000);
      const [before, after] = track.split(3000);

      expect(createTrackWith(before).getEdit().segments).toEqual([{ startMs: 1000, endMs: 4000 }]);
      expect(createTrackWith(after).getEdit()).toMatchObject({
        sourceDurationMs: 10_000,
        segments: [{ startMs: 4000, endMs: 10_000 }],
      });
    });

    it('gives the same audio when its segments are kept from the original', () => {
      const original = Clip.join([createClip(2), createClip(3)]);
      const track = createTrackWith(original);
      cut(track, 333.3, 1234.5);
      cut(track, 700.7, 1999.9);

      const repeated = original.keepRanges(track.getEdit().segments);

      expect(repeated.segments).toEqual(track.getClip()?.segments);
    });

    it('includes the fades', () => {
      const track = createTrackWith(createClip(10));
      track.setFadeIn(2000);
      track.setFadeOut(1000, 's-curve');

      expect(track.getEdit().fades).toEqual({
        fadeInMs: 2000,
        fadeInCurve: 'linear',
        fadeOutMs: 1000,
        fadeOutCurve: 's-curve',
      });
    });

    it('includes the fades of the selections, in the time of the result', () => {
      const track = createTrackWith(createClip(10));
      cut(track, 0, 1000);
      track.setSelection(2000, 3000);
      track.fadeSelections('out', 's-curve');

      expect(track.getEdit().rangeFades).toEqual([
        { startMs: 2000, endMs: 3000, direction: 'out', curve: 's-curve' },
      ]);
    });

    it('is a copy that JSON keeps complete', () => {
      const track = createTrackWith(createClip(10));
      track.setSelection(2000, 3000);
      track.fadeSelections('in');
      const edit = track.getEdit();
      expect(JSON.parse(JSON.stringify(edit))).toEqual(edit);

      edit.rangeFades[0].startMs = 500;
      expect(track.rangeFades[0].startMs).toBe(2000);
      edit.fades.fadeInMs = 500;
      edit.segments[0].startMs = 500;
      expect(track.getEdit()).toMatchObject({
        segments: [{ startMs: 0, endMs: 10_000 }],
        fades: NO_FADES,
      });
    });

    it('has no segments when everything has been cut', () => {
      const track = createTrackWith(createClip(10));
      cut(track, 0, 10_000);

      expect(track.getEdit()).toMatchObject({ sourceDurationMs: 10_000, segments: [] });
    });

    it('fails without a clip', () => {
      expect(() => createTrack().getEdit()).toThrow('No clip loaded');
    });

    it.each<[string, (track: Track) => void]>([
      ['volume', (track) => (track.volume = 0.5)],
      ['pan', (track) => (track.pan = -1)],
      ['volume automation', (track) => track.addVolumePoint(1000, 0.5)],
      ['pan automation', (track) => track.addPanPoint(1000, 0.5)],
      ['normalize effect', (track) => track.addEffect('normalize')],
    ])('fails instead of leaving out the %s', (name, change) => {
      const track = createTrackWith(createClip(10));
      change(track);

      expect(() => track.getEdit()).toThrow(new RegExp(`: ${name}$`));
    });

    it('names everything it cannot describe', () => {
      const track = createTrackWith(createClip(10));
      track.volume = 0.5;
      track.addEffect('gain');

      expect(() => track.getEdit()).toThrow('volume, gain effect');
    });

    it('ignores what does not change the sound of the track', () => {
      const track = createTrackWith(createClip(10));
      const effect = track.addEffect('gain');
      track.effects.setBypassed(effect.id, true);
      track.muted = true;
      track.solo = true;

      expect(track.getEdit().segments).toEqual([{ startMs: 0, endMs: 10_000 }]);
    });
  });
});
