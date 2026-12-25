import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Clip } from '../clip';
import { KroppAudioEngine } from '../engine';
import type { Track } from '../track';
import { createMockAudioBuffer } from './test-utils';

function createClip(seconds: number): Clip {
  return new Clip(createMockAudioBuffer({ length: seconds * 1000, sampleRate: 1000 }));
}

describe('KroppAudioEngine history', () => {
  let engine: KroppAudioEngine;
  let track: Track;

  beforeEach(() => {
    engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    track = engine.addTrack(createClip(10), { name: 'Voice' });
  });

  function trackIds(): string[] {
    return engine.getAllTracks().map((t) => t.id);
  }

  it('undoes and redoes a cut of several regions as one step', () => {
    const original = track.getClip();
    track.addSelection(1000, 2000);
    track.addSelection(5000, 7000);
    track.cut();
    const edited = track.getClip();
    expect(track.durationMs).toBe(7000);

    expect(engine.undo()).toBe(true);
    expect(track.getClip()).toBe(original);

    expect(engine.redo()).toBe(true);
    expect(track.getClip()).toBe(edited);
  });

  it('undoes and redoes a trim', () => {
    track.setSelection(1000, 4000);
    track.trim();

    engine.undo();
    expect(track.durationMs).toBe(10000);
    engine.redo();
    expect(track.durationMs).toBe(3000);
  });

  it('undoes edits of different tracks in reverse order', () => {
    const music = engine.addTrack(createClip(20));
    track.setSelection(0, 1000);
    track.cut();
    music.setSelection(0, 5000);
    music.cut();

    engine.undo();
    expect([track.durationMs, music.durationMs]).toEqual([9000, 20000]);
    engine.undo();
    expect([track.durationMs, music.durationMs]).toEqual([10000, 20000]);
  });

  describe('cutSelections', () => {
    let music: Track;

    beforeEach(() => {
      music = engine.addTrack(createClip(20));
    });

    const durations = () => [track.durationMs, music.durationMs];

    it('cuts the selected regions of every track as one step', () => {
      track.addSelection(0, 1000);
      track.addSelection(2000, 3000);
      music.setSelection(0, 5000);

      expect(engine.cutSelections()).toEqual([track, music]);
      expect(durations()).toEqual([8000, 15000]);

      engine.undo();
      expect(durations()).toEqual([10000, 20000]);
      engine.redo();
      expect(durations()).toEqual([8000, 15000]);
    });

    it('clears the selections and emits edit:cut for each track when everything is cut', () => {
      engine.reorderTracks([music.id, track.id]);
      engine.undo();
      track.setSelection(0, 1000);
      music.setSelection(0, 5000);
      const expected = [track, music].map((t) => ({
        trackId: t.id,
        regions: t.getSelectedRegions(),
      }));
      const cuts: unknown[] = [];
      engine.on('edit:cut', (payload) => {
        cuts.push({ payload, durations: durations(), canRedo: engine.canRedo() });
      });

      engine.cutSelections();

      expect(cuts).toEqual(
        expected.map((payload) => ({ payload, durations: [9000, 15000], canRedo: false })),
      );
      expect([...track.getSelectedRegions(), ...music.getSelectedRegions()]).toEqual([]);
    });

    it('leaves out the tracks whose selection contains no audio', () => {
      track.setSelection(50000, 60000);
      expect(engine.cutSelections()).toEqual([]);
      music.setSelection(0, 5000);
      expect(engine.cutSelections()).toEqual([music]);

      engine.undo();
      expect(durations()).toEqual([10000, 20000]);
      engine.undo();
      expect(trackIds()).toEqual([track.id]);
    });
  });

  it('does not record an edit that changes nothing', () => {
    track.setSelection(50000, 60000);
    track.cut();
    expect(() => track.trim()).toThrow();
    engine.reorderTracks([track.id]);

    engine.undo();
    expect(engine.canUndo()).toBe(false);
  });

  it('keeps an offset changed after the edit', () => {
    track.setSelection(0, 1000);
    track.cut();
    track.setOffset(3000);

    engine.undo();
    expect(track.getClip()?.getOffsetMs()).toBe(3000);
    track.setOffset(500);
    engine.redo();
    expect(track.getClip()?.getOffsetMs()).toBe(500);
  });

  it('undoes and redoes adding a track', () => {
    const added = vi.fn();
    const removed = vi.fn();
    engine.on('track:added', added);
    engine.on('track:removed', removed);

    engine.undo();
    expect(trackIds()).toEqual([]);
    expect(removed).toHaveBeenCalledWith({ track, index: 0 });

    engine.redo();
    expect(engine.getTrack(track.id)).toBe(track);
    expect(added).toHaveBeenCalledWith({ track, index: 0 });
  });

  it('puts a removed track back in its place', () => {
    const second = engine.addTrack(createClip(1));
    const third = engine.addTrack(createClip(1));
    engine.removeTrack(second.id);

    engine.undo();
    expect(trackIds()).toEqual([track.id, second.id, third.id]);
    engine.redo();
    expect(trackIds()).toEqual([track.id, third.id]);
  });

  it('undoes and redoes reordering tracks', () => {
    const second = engine.addTrack(createClip(1));
    engine.reorderTracks([second.id, track.id]);

    engine.undo();
    expect(trackIds()).toEqual([track.id, second.id]);
    engine.redo();
    expect(trackIds()).toEqual([second.id, track.id]);
  });

  describe('timeline duration', () => {
    it('follows edits, undo and redo', () => {
      track.setSelection(0, 4000);
      track.cut();
      expect(engine.getTimeline().durationMs).toBe(6000);
      engine.undo();
      expect(engine.getTimeline().durationMs).toBe(10000);
      engine.redo();
      expect(engine.getTimeline().durationMs).toBe(6000);
    });

    it('follows offset and clip changes', () => {
      track.setOffset(2500);
      expect(engine.getTimeline().durationMs).toBe(12500);
      track.setClip(createClip(3));
      expect(engine.getTimeline().durationMs).toBe(3000);
      track.removeClip();
      expect(engine.getTimeline().durationMs).toBe(0);
    });

    it('keeps the playhead inside the timeline', () => {
      engine.getTimeline().playheadMs = 9000;
      track.setSelection(2000, 10000);
      track.cut();
      expect(engine.getTimeline().playheadMs).toBe(2000);
    });
  });

  describe('splitAtPlayhead', () => {
    it('moves the second half to another track in one step', () => {
      const original = track.getClip();
      track.setOffset(1000);
      engine.getTimeline().playheadMs = 5000;

      const secondHalf = engine.splitAtPlayhead(track.id);

      expect(track.durationMs).toBe(4000);
      expect(secondHalf.durationMs).toBe(6000);
      expect(secondHalf.getClip()?.getOffsetMs()).toBe(5000);
      expect(secondHalf.name).toBe('Voice (Split)');
      expect(engine.getTimeline().durationMs).toBe(11000);

      engine.undo();
      expect(track.getClip()).toBe(original);
      expect(trackIds()).toEqual([track.id]);

      engine.redo();
      expect(track.durationMs).toBe(4000);
      expect(trackIds()).toEqual([track.id, secondHalf.id]);
    });

    it('makes both halves sound the same', () => {
      track.volume = 0.3;
      track.pan = -0.5;
      track.muted = true;
      track.solo = true;
      const gain = track.addEffect('gain', { amount: 0.5 });
      track.effects.setBypassed(gain.id, true);
      engine.getTimeline().playheadMs = 5000;

      const secondHalf = engine.splitAtPlayhead(track.id);

      expect(secondHalf).toMatchObject({ volume: 0.3, pan: -0.5, muted: true, solo: true });
      const [copy] = secondHalf.effects.getAllEffects();
      expect(copy).toMatchObject({ type: 'gain', params: { amount: 0.5 }, bypassed: true });
      secondHalf.effects.updateEffectParams(copy.id, { amount: 2 });
      expect(track.effects.getEffect(gain.id)?.params.amount).toBe(0.5);
    });

    it('changes nothing when the playhead is outside the clip', () => {
      track.setOffset(1000);
      engine.getTimeline().playheadMs = 500;

      expect(() => engine.splitAtPlayhead(track.id)).toThrow('Split point is outside the clip');
      expect(() => engine.splitAtPlayhead('missing')).toThrow('Track not found');
      expect(trackIds()).toEqual([track.id]);
      expect(track.durationMs).toBe(10000);
    });
  });
});
