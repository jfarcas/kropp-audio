import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Clip } from '../clip';
import { KroppAudioEngine } from '../engine';
import type { FadeDirection } from '../fade';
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

  it('gives the edit of each step', () => {
    const whole = track.getEdit();
    track.setSelection(1000, 2000);
    track.cut();
    track.setFadeIn(500);
    const edited = track.getEdit();

    engine.undo();
    engine.undo();
    expect(track.getEdit()).toEqual(whole);

    engine.redo();
    engine.redo();
    expect(track.getEdit()).toEqual(edited);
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

  it('undoes an offset changed after an edit before the edit', () => {
    const offset = () => track.getClip()?.getOffsetMs();
    track.setSelection(0, 1000);
    track.cut();
    track.setOffset(3000);

    engine.undo();
    expect([offset(), track.durationMs]).toEqual([0, 9000]);
    engine.undo();
    expect([offset(), track.durationMs]).toEqual([0, 10000]);
    engine.redo();
    engine.redo();
    expect([offset(), track.durationMs]).toEqual([3000, 9000]);
  });

  describe('markers', () => {
    const addMarker = (timeMs: number) => track.regions.createRegion(timeMs, timeMs, 'marker');
    const markers = (of = track) =>
      of.regions
        .getAllRegions()
        .filter((r) => r.type === 'marker')
        .map((r) => r.startMs);

    beforeEach(() => {
      for (const timeMs of [1000, 2500, 6000, 9000]) addMarker(timeMs);
    });

    it('stay on the same audio after a cut, and the ones of the removed audio disappear', () => {
      track.addSelection(2000, 3000);
      track.addSelection(7000, 8000);
      track.cut();
      expect(markers()).toEqual([1000, 5000, 7000]);

      engine.undo();
      expect(markers()).toEqual([1000, 2500, 6000, 9000]);
      engine.redo();
      expect(markers()).toEqual([1000, 5000, 7000]);
    });

    it('stay on the same audio when the cut is of all the tracks', () => {
      track.setSelection(2000, 3000);
      engine.cutSelections();
      expect(markers()).toEqual([1000, 5000, 8000]);

      engine.undo();
      expect(markers()).toEqual([1000, 2500, 6000, 9000]);
    });

    it('stay on the same audio after a trim', () => {
      track.addSelection(2000, 3000);
      track.addSelection(5000, 7000);
      track.trim();
      expect(markers()).toEqual([500, 2000]);

      engine.undo();
      expect(markers()).toEqual([1000, 2500, 6000, 9000]);
    });

    it('go with their half of a split', () => {
      engine.getTimeline().playheadMs = 5000;
      const secondHalf = engine.splitAtPlayhead(track.id);
      expect([markers(), markers(secondHalf)]).toEqual([
        [1000, 2500],
        [1000, 4000],
      ]);

      engine.undo();
      expect(markers()).toEqual([1000, 2500, 6000, 9000]);
    });

    it('changed after a cut are restored one step at a time, in both directions', () => {
      const [first, , third] = track.regions.getAllRegions();
      track.setSelection(2000, 3000);
      track.cut();
      addMarker(7000);
      track.regions.moveRegion(third.id, 500);
      track.regions.removeRegion(first.id);
      const states = [
        [1000, 2500, 6000, 9000],
        [1000, 5000, 8000],
        [1000, 5000, 7000, 8000],
        [1000, 5500, 7000, 8000],
        [5500, 7000, 8000],
      ];
      expect(markers()).toEqual(states[4]);

      for (const state of states.slice(0, -1).reverse()) {
        engine.undo();
        expect(markers()).toEqual(state);
      }
      for (const state of states.slice(1)) {
        engine.redo();
        expect(markers()).toEqual(state);
      }
      for (let i = 0; i < 4; i++) engine.undo();
      expect(markers()).toEqual(states[0]);
    });

    it('changed before and after a trim and a split are restored in any order', () => {
      const [first] = track.regions.getAllRegions();
      const state = () => engine.getAllTracks().map((t) => markers(t));
      const states = [state()];
      const change = (edit: () => void) => {
        edit();
        states.push(state());
      };
      change(() => track.regions.moveRegion(first.id, 200));
      change(() => {
        track.setSelection(1000, 7000);
        track.trim();
      });
      change(() => track.regions.updateRegion(first.id, { startMs: 700, endMs: 700 }));
      let secondHalf = track;
      change(() => {
        engine.getTimeline().playheadMs = 3000;
        secondHalf = engine.splitAtPlayhead(track.id);
      });
      change(() => secondHalf.regions.moveRegion(secondHalf.regions.getAllRegions()[0].id, -300));
      expect(states).toEqual([
        [[1000, 2500, 6000, 9000]],
        [[1200, 2500, 6000, 9000]],
        [[200, 1500, 5000]],
        [[700, 1500, 5000]],
        [[700, 1500], [2000]],
        [[700, 1500], [1700]],
      ]);

      for (let round = 0; round < 2; round++) {
        for (const expected of states.slice(0, -1).reverse()) {
          engine.undo();
          expect(state()).toEqual(expected);
        }
        for (const expected of states.slice(1)) {
          engine.redo();
          expect(state()).toEqual(expected);
        }
      }
    });

    it('at the edges of a cut are kept', () => {
      track.setSelection(1000, 6000);
      track.cut();

      expect(markers()).toEqual([1000, 1000, 4000]);
    });

    it('do not make a region with duration disappear if part of its audio is kept', () => {
      const loop = track.regions.createRegion(1500, 4000, 'loop');
      track.setSelection(3000, 5000);
      track.cut();
      expect([loop.startMs, loop.endMs]).toEqual([1500, 3000]);

      engine.undo();
      expect([loop.startMs, loop.endMs]).toEqual([1500, 4000]);
    });
  });

  describe('of the regions', () => {
    const regions = () =>
      track.regions.getAllRegions().map(({ id, type, startMs, endMs, label }) => {
        return { id, type, startMs, endMs, label };
      });

    it('undoes and redoes adding one with its name in one step, and keeps the same region', () => {
      const chorus = track.regions.createRegion(1000, 1000, 'marker', 'Chorus');
      const added = regions();
      expect(added).toEqual([
        { id: chorus.id, type: 'marker', startMs: 1000, endMs: 1000, label: 'Chorus' },
      ]);

      engine.undo();
      expect(regions()).toEqual([]);
      engine.redo();
      expect(regions()).toEqual(added);
      expect(track.regions.getRegion(chorus.id)).toBe(chorus);
    });

    it('undoes and redoes naming, moving, resizing and removing them', () => {
      const { id } = track.regions.createRegion(1000, 2000, 'loop');
      const states = [regions()];
      for (const change of [
        () => track.regions.updateRegion(id, { label: 'Verse' }),
        () => track.regions.moveRegion(id, 500),
        () => track.regions.updateRegion(id, { endMs: 4000 }),
        () => track.regions.removeRegion(id),
      ]) {
        change();
        states.push(regions());
      }
      expect(
        states.map(([region]) => region && [region.startMs, region.endMs, region.label]),
      ).toEqual([
        [1000, 2000, undefined],
        [1000, 2000, 'Verse'],
        [1500, 2500, 'Verse'],
        [1500, 4000, 'Verse'],
        undefined,
      ]);

      for (const state of states.slice(0, -1).reverse()) {
        engine.undo();
        expect(regions()).toEqual(state);
      }
      for (const state of states.slice(1)) {
        engine.redo();
        expect(regions()).toEqual(state);
      }
    });

    it('undoes in one step a marker that is being dragged or whose name is being typed', () => {
      const { id } = track.regions.createRegion(1000, 1000, 'marker');
      for (let i = 0; i < 3; i++) track.regions.moveRegion(id, 100);
      for (const label of ['C', 'Ch', 'Cho']) track.regions.updateRegion(id, { label });

      engine.undo();
      expect(regions()[0]).toMatchObject({ startMs: 1300, label: undefined });
      engine.undo();
      expect(regions()[0]).toMatchObject({ startMs: 1000, endMs: 1000 });
      engine.redo();
      expect(regions()[0]).toMatchObject({ startMs: 1300, endMs: 1300 });
      engine.redo();
      expect(regions()[0]).toMatchObject({ startMs: 1300, label: 'Cho' });
    });

    it('removes several in one step', () => {
      const ids = [1000, 2000, 3000].map(
        (timeMs) => track.regions.createRegion(timeMs, timeMs, 'marker').id,
      );
      const before = regions();

      track.regions.removeRegions([ids[0], ids[2], 'missing']);
      expect(regions()).toEqual([before[1]]);

      engine.undo();
      expect(regions()).toEqual(before);
      engine.redo();
      expect(regions()).toEqual([before[1]]);
    });

    it('does not record a change that leaves them the same', () => {
      const { id } = track.regions.createRegion(1000, 1000, 'marker', 'Chorus');
      track.regions.updateRegion(id, { startMs: 1000, label: 'Chorus' });
      track.regions.moveRegion(id, 0);
      track.regions.removeRegion('missing');
      track.regions.removeRegions([]);

      engine.undo();
      expect(regions()).toEqual([]);
    });

    it('emits track:changed, also when undoing and redoing', () => {
      const changed = vi.fn();
      engine.on('track:changed', changed);
      track.regions.createRegion(1000, 1000, 'marker');
      engine.undo();
      engine.redo();

      expect(changed).toHaveBeenCalledTimes(3);
    });

    it('leaves the selections out, also while they are dragged', () => {
      const marker = track.regions.createRegion(1000, 1000, 'marker');
      track.regions.moveRegion(marker.id, 100);
      engine.undo();

      const selection = track.regions.setSelection(1000, 2000);
      const added = track.regions.addSelection(5000, 6000);
      track.regions.updateRegion(selection.id, { endMs: 3000 });
      track.regions.moveRegion(selection.id, 500);
      track.regions.removeRegion(added.id);
      expect(engine.canRedo()).toBe(true);

      engine.redo();
      engine.undo();
      engine.undo();
      expect(regions()).toEqual([
        { id: selection.id, type: 'selection', startMs: 1500, endMs: 3500, label: undefined },
      ]);
      track.clearSelections();
      expect(engine.canRedo()).toBe(true);
    });

    it('records only the markers when a selection is removed with them', () => {
      const marker = track.regions.createRegion(1000, 1000, 'marker');
      const selection = track.regions.setSelection(2000, 3000);
      track.regions.removeRegions([marker.id, selection.id]);
      expect([regions(), track.regions.hasSelection()]).toEqual([[], false]);

      engine.undo();

      expect(regions().map(({ id }) => id)).toEqual([marker.id]);
    });
  });

  describe('of the mix', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it.each(['volume', 'pan'] as const)('undoes and redoes a change of %s', (property) => {
      const initial = track[property];
      track[property] = 0.5;

      engine.undo();
      expect(track[property]).toBe(initial);
      engine.redo();
      expect(track[property]).toBe(0.5);
    });

    it.each(['muted', 'solo'] as const)('undoes and redoes every toggle of %s', (property) => {
      track[property] = true;
      track[property] = false;
      track[property] = false;

      engine.undo();
      expect(track[property]).toBe(true);
      engine.undo();
      expect(track[property]).toBe(false);
      engine.redo();
      expect(track[property]).toBe(true);
    });

    it('undoes and redoes the name, in one step while it is typed', () => {
      vi.useFakeTimers();
      for (const name of ['G', 'Gu', 'Guitar']) track.name = name;
      vi.advanceTimersByTime(1000);
      track.name = 'Bass';
      track.name = 'Bass';

      engine.undo();
      expect(track.name).toBe('Guitar');
      engine.undo();
      expect(track.name).toBe('Voice');
      engine.redo();
      expect(track.name).toBe('Guitar');
    });

    it('undoes in one step the changes of a slider that is being dragged', () => {
      vi.useFakeTimers();
      for (const volume of [0.9, 0.8, 0.7]) {
        track.volume = volume;
        vi.advanceTimersByTime(100);
      }
      vi.advanceTimersByTime(1000);
      track.volume = 0.2;

      engine.undo();
      expect(track.volume).toBe(0.7);
      engine.undo();
      expect(track.volume).toBe(1);
      engine.redo();
      expect(track.volume).toBe(0.7);
    });

    it('keeps apart the changes of different values and tracks', () => {
      const music = engine.addTrack(createClip(20));
      track.volume = 0.5;
      music.volume = 0.5;
      track.pan = 1;

      engine.undo();
      expect([track.volume, music.volume, track.pan]).toEqual([0.5, 0.5, 0]);
      engine.undo();
      expect([track.volume, music.volume]).toEqual([0.5, 1]);
    });

    it('does not join a change with another one that has been undone or redone', () => {
      track.volume = 0.5;
      engine.undo();
      engine.redo();
      track.volume = 0.2;

      engine.undo();
      expect(track.volume).toBe(0.5);
    });

    it('does not record a change to the same value', () => {
      track.volume = 1;
      track.volume = 5;
      track.volume = 2;
      track.setOffset(0);

      engine.undo();
      engine.undo();
      expect(engine.canUndo()).toBe(false);
    });

    it('is not recorded when it is the initial one of a track', () => {
      engine.addTrack(createClip(1), { volume: 0.5, pan: 1 });

      engine.undo();
      engine.undo();
      expect(engine.canUndo()).toBe(false);
    });
  });

  describe('of the effects', () => {
    const types = () => track.effects.getAllEffects().map(({ type }) => type);

    it('undoes and redoes adding, moving and removing them', () => {
      const gain = track.addEffect('gain');
      track.addEffect('fade-in');
      track.addEffect('normalize');
      track.effects.moveEffect(gain.id, 1);
      track.removeEffect(gain.id);
      expect(types()).toEqual(['fade-in', 'normalize']);

      engine.undo();
      expect(types()).toEqual(['fade-in', 'gain', 'normalize']);
      engine.undo();
      expect(types()).toEqual(['gain', 'fade-in', 'normalize']);
      engine.undo();
      expect(types()).toEqual(['gain', 'fade-in']);
      for (let i = 0; i < 3; i++) engine.redo();
      expect(types()).toEqual(['fade-in', 'normalize']);
    });

    it('undoes and redoes their parameters and their bypass', () => {
      const { id } = track.addEffect('gain', { amount: 1 });
      const state = () => {
        const effect = track.effects.getEffect(id);
        return [effect?.params.amount, effect?.bypassed];
      };
      track.effects.updateEffectParams(id, { amount: 0.8 });
      track.effects.updateEffectParams(id, { amount: 0.5 });
      track.effects.setBypassed(id, true);

      engine.undo();
      expect(state()).toEqual([0.5, false]);
      engine.undo();
      expect(state()).toEqual([1, false]);
      engine.redo();
      engine.redo();
      expect(state()).toEqual([0.5, true]);
    });

    it('emits track:changed, also when undoing', () => {
      const changed = vi.fn();
      engine.on('track:changed', changed);

      const { id } = track.addEffect('gain');
      track.effects.moveEffect(id, 0);
      engine.undo();

      expect(changed).toHaveBeenCalledTimes(2);
      expect(changed).toHaveBeenCalledWith({ track });
    });

    it('does not record a change that leaves them the same', () => {
      const { id } = track.addEffect('gain', { amount: 1 });
      track.effects.setBypassed(id, false);
      track.effects.moveEffect(id, 3);
      track.effects.updateEffectParams(id, { amount: 1 });
      track.removeEffect('missing');

      engine.undo();
      expect(types()).toEqual([]);
    });
  });

  describe('of the fades', () => {
    const fades = (of = track) => [of.fadeInMs, of.fadeInCurve, of.fadeOutMs, of.fadeOutCurve];

    it('undoes and redoes them, and emits track:changed', () => {
      const changed = vi.fn();
      engine.on('track:changed', changed);

      track.setFadeIn(1000, 's-curve');
      track.setFadeOut(2000, 'exponential');
      expect(changed).toHaveBeenCalledTimes(2);

      engine.undo();
      expect(fades()).toEqual([1000, 's-curve', 0, 'linear']);
      engine.undo();
      expect(fades()).toEqual([0, 'linear', 0, 'linear']);
      engine.redo();
      engine.redo();
      expect(fades()).toEqual([1000, 's-curve', 2000, 'exponential']);
      expect(changed).toHaveBeenCalledTimes(6);
    });

    it('undoes in one step the changes of a handle that is being dragged', () => {
      for (const durationMs of [100, 200, 300]) track.setFadeIn(durationMs);
      track.setFadeIn(300);

      engine.undo();

      expect(track.fadeInMs).toBe(0);
    });

    it('go with their half of a split', () => {
      track.setFadeIn(1000, 's-curve');
      track.setFadeOut(2000, 'exponential');
      engine.getTimeline().playheadMs = 5000;

      const secondHalf = engine.splitAtPlayhead(track.id);
      expect(fades()).toEqual([1000, 's-curve', 0, 'linear']);
      expect(fades(secondHalf)).toEqual([0, 'linear', 2000, 'exponential']);

      engine.undo();
      expect(fades()).toEqual([1000, 's-curve', 2000, 'exponential']);
      engine.redo();
      expect(fades()).toEqual([1000, 's-curve', 0, 'linear']);
    });
  });

  describe('of the fades of the selections', () => {
    const fades = (of = track) =>
      of.rangeFades.map(({ startMs, endMs, direction }) => [startMs, endMs, direction]);

    function fade(startMs: number, endMs: number, direction: FadeDirection = 'in'): void {
      track.setSelection(startMs, endMs);
      track.fadeSelections(direction);
    }

    function cut(startMs: number, endMs: number): void {
      track.setSelection(startMs, endMs);
      track.cut();
    }

    it('fades all the selected regions in one step, and emits track:changed', () => {
      track.addSelection(1000, 2000);
      track.addSelection(5000, 7000);
      const changed = vi.fn();
      engine.on('track:changed', changed);

      track.fadeSelections('out', 'exponential');

      const expected = [
        { startMs: 1000, endMs: 2000, direction: 'out', curve: 'exponential' },
        { startMs: 5000, endMs: 7000, direction: 'out', curve: 'exponential' },
      ];
      expect(track.rangeFades).toEqual(expected);
      expect(track.getSelectedRegions()).toHaveLength(2);
      engine.undo();
      expect(track.rangeFades).toEqual([]);
      engine.redo();
      expect(track.rangeFades).toEqual(expected);
      expect(changed).toHaveBeenCalledTimes(3);
    });

    it('does nothing without selected audio', () => {
      track.fadeSelections('in');
      fade(10_000, 12_000);

      expect(track.rangeFades).toEqual([]);
      // Adding the track is the last step.
      engine.undo();
      expect(engine.getAllTracks()).toEqual([]);
    });

    it('fades overlapping selections once, and only inside the clip', () => {
      track.addSelection(-500, 2000);
      track.addSelection(1000, 3000);
      track.addSelection(9000, 12_000);

      track.fadeSelections('in');

      expect(fades()).toEqual([
        [0, 3000, 'in'],
        [9000, 10_000, 'in'],
      ]);
    });

    it('replaces the fade of the same selection, and keeps the one in the other direction', () => {
      fade(1000, 2000);
      fade(1000, 2000, 'out');
      track.fadeSelections('in', 's-curve');
      expect(track.rangeFades.map(({ direction, curve }) => [direction, curve])).toEqual([
        ['out', 'linear'],
        ['in', 's-curve'],
      ]);

      track.fadeSelections('in', 's-curve');
      engine.undo();
      expect(track.rangeFades[0].curve).toBe('linear');
      expect(fades()).toHaveLength(2);
    });

    it('can be changed and removed', () => {
      fade(1000, 2000);
      fade(4000, 5000, 'out');

      track.setRangeFades(track.rangeFades.filter(({ direction }) => direction === 'out'));
      expect(fades()).toEqual([[4000, 5000, 'out']]);

      engine.undo();
      expect(fades()).toHaveLength(2);
    });

    it('stay on the same audio after a cut, and disappear with it', () => {
      fade(1000, 2000);
      fade(3000, 5000, 'out');
      fade(6000, 8000);

      cut(500, 2500);
      expect(fades()).toEqual([
        [1000, 3000, 'out'],
        [4000, 6000, 'in'],
      ]);

      engine.undo();
      expect(fades()).toEqual([
        [1000, 2000, 'in'],
        [3000, 5000, 'out'],
        [6000, 8000, 'in'],
      ]);
      engine.redo();
      expect(fades()).toHaveLength(2);
    });

    it('go along all the audio that a cut leaves of their range', () => {
      fade(1000, 5000);
      cut(2000, 3000);
      expect(fades()).toEqual([[1000, 4000, 'in']]);

      track.setSelection(3000, 6000);
      track.trim();
      expect(fades()).toEqual([[0, 1000, 'in']]);
    });

    it('go with their half of a split', () => {
      fade(1000, 2000);
      fade(4000, 6000);
      fade(7000, 8000, 'out');
      engine.getTimeline().playheadMs = 5000;

      const secondHalf = engine.splitAtPlayhead(track.id);

      expect(fades()).toEqual([
        [1000, 2000, 'in'],
        [4000, 5000, 'in'],
      ]);
      expect(fades(secondHalf)).toEqual([
        [0, 1000, 'in'],
        [2000, 3000, 'out'],
      ]);
      engine.undo();
      expect(fades()).toHaveLength(3);
    });
  });

  describe.each([
    'volumeAutomationPoints',
    'panAutomationPoints',
  ] as const)('of %s', (automation) => {
    const values = (of = track) =>
      of[automation].getPoints().map(({ timeMs, value }) => [timeMs, value]);

    it('undoes and redoes every change of the points', () => {
      const points = track[automation];
      const first = points.addPoint(1000, 1);
      points.addPoint(3000, 0);
      points.updatePoint(first.id, { timeMs: 4000, value: 0.5 });
      points.setInterpolation('step');
      points.removePoint(first.id);
      points.clear();

      const undone = Array.from({ length: 5 }, () => {
        engine.undo();
        return [values(), points.getValueAtTime(3500)];
      });

      expect(undone).toEqual([
        [[[3000, 0]], 0],
        [
          [
            [3000, 0],
            [4000, 0.5],
          ],
          0,
        ],
        [
          [
            [3000, 0],
            [4000, 0.5],
          ],
          0.25,
        ],
        [
          [
            [1000, 1],
            [3000, 0],
          ],
          0,
        ],
        [[[1000, 1]], 1],
      ]);
      for (let i = 0; i < 3; i++) engine.redo();
      expect(values()).toEqual([
        [3000, 0],
        [4000, 0.5],
      ]);
      expect(points.getValueAtTime(3500)).toBe(0);
    });

    it('undoes in one step the changes of a point that is being dragged', () => {
      const point = track[automation].addPoint(1000, 1);
      for (const value of [0.9, 0.8, 0.7]) track[automation].updatePoint(point.id, { value });

      engine.undo();

      expect(values()).toEqual([[1000, 1]]);
    });

    it('undoes in one step a point that is added and dragged', () => {
      track[automation].addPoint(3000, 1);
      const point = track[automation].addPoint(1000, 1);
      for (const value of [0.9, 0.8]) {
        track[automation].updatePoint(point.id, { timeMs: 1000 * value, value });
      }

      engine.undo();
      expect(values()).toEqual([[3000, 1]]);
      engine.redo();
      expect(values()).toEqual([
        [800, 0.8],
        [3000, 1],
      ]);
    });

    it('adds several points in one step', () => {
      track[automation].addPoint(2000, 0.5);

      const added = track[automation].addPoints([
        { timeMs: 3000, value: 0 },
        { timeMs: 1000, value: 1 },
      ]);
      const all = [
        [1000, 1],
        [2000, 0.5],
        [3000, 0],
      ];
      expect(added.map(({ timeMs, value }) => [timeMs, value])).toEqual([all[2], all[0]]);
      expect(values()).toEqual(all);

      engine.undo();
      expect(values()).toEqual([[2000, 0.5]]);
      engine.redo();
      expect(values()).toEqual(all);
    });

    it('does not record adding no points', () => {
      track[automation].addPoint(1000, 1);
      track[automation].addPoints([]);

      engine.undo();

      expect(values()).toEqual([]);
    });

    it('does not record a change that leaves them the same', () => {
      const point = track[automation].addPoint(1000, 1);
      track[automation].updatePoint(point.id, { timeMs: 1000, value: 1 });
      track[automation].setInterpolation('linear');
      track[automation].removePoint('missing');

      engine.undo();

      expect(values()).toEqual([]);
    });

    it('emits track:changed, also when undoing', () => {
      const changed = vi.fn();
      engine.on('track:changed', changed);

      track[automation].addPoint(1000, 1);
      engine.undo();

      expect(changed).toHaveBeenCalledTimes(2);
    });

    it('stay on the same audio after a cut', () => {
      for (const [timeMs, value] of [
        [2000, 0],
        [6000, 1],
      ]) {
        track[automation].addPoint(timeMs, value);
      }
      const original = values();
      track.setSelection(3000, 5000);
      track.cut();
      expect(values()).toEqual([
        [2000, 0],
        [3000, 0.25],
        [3000, 0.75],
        [4000, 1],
      ]);

      engine.undo();
      expect(values()).toEqual(original);
      engine.redo();
      expect(values()).toHaveLength(4);
    });

    it('go with their half of a split', () => {
      track[automation].setInterpolation('smooth');
      track[automation].addPoint(2000, 0);
      track[automation].addPoint(6000, 1);
      const before = [3000, 5000].map((ms) => track[automation].getValueAtTime(ms));
      engine.getTimeline().playheadMs = 4000;

      const secondHalf = engine.splitAtPlayhead(track.id);

      expect(values()).toEqual([
        [2000, 0],
        [4000, 0.5],
      ]);
      expect(values(secondHalf)).toEqual([
        [0, 0.5],
        [2000, 1],
      ]);
      expect(track[automation].getValueAtTime(3000)).toBeCloseTo(before[0], 9);
      expect(secondHalf[automation].getValueAtTime(1000)).toBeCloseTo(before[1], 9);
      engine.undo();
      expect(values()).toEqual([
        [2000, 0],
        [6000, 1],
      ]);
    });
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

  it('clears the history and keeps the tracks as they are', () => {
    track.setSelection(1000, 2000);
    track.cut();
    track.volume = 0.5;
    engine.undo();
    const edited = track.getClip();

    engine.clearHistory();

    expect(engine.canUndo()).toBe(false);
    expect(engine.canRedo()).toBe(false);
    expect(engine.undo()).toBe(false);
    expect(engine.redo()).toBe(false);
    expect(trackIds()).toEqual([track.id]);
    expect(track.getClip()).toBe(edited);
  });

  it('undoes only the edits made after clearing the history', () => {
    track.volume = 0.8;
    engine.clearHistory();
    track.volume = 0.5;

    expect(engine.undo()).toBe(true);
    expect(track.volume).toBe(0.8);
    expect(engine.canUndo()).toBe(false);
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

  it('puts a removed track back with its name, its markers and its mix', () => {
    track.name = 'Lead';
    track.muted = true;
    track.solo = true;
    const marker = track.regions.createRegion(1000, 1000, 'marker', 'Chorus');
    engine.removeTrack(track.id);

    engine.undo();

    const [restored] = engine.getAllTracks();
    expect(restored).toMatchObject({ name: 'Lead', muted: true, solo: true });
    expect(restored.regions.getAllRegions()).toEqual([marker]);
    for (let i = 0; i < 4; i++) engine.undo();
    expect(restored).toMatchObject({ name: 'Voice', muted: false, solo: false });
    expect(restored.regions.getAllRegions()).toEqual([]);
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
