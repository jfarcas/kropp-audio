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
});
