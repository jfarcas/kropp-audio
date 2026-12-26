import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Clip } from '../clip';
import { KroppAudioEngine, type KroppAudioEvents } from '../engine';
import type { Track } from '../track';
import { createMockAudioBuffer } from './test-utils';

describe('KroppAudioEngine events', () => {
  let engine: KroppAudioEngine;
  let track: Track;

  beforeEach(() => {
    engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    track = engine.addTrack(new Clip(createMockAudioBuffer({ length: 10000, sampleRate: 1000 })));
  });

  function listen<K extends keyof KroppAudioEvents>(event: K) {
    const listener = vi.fn<(payload: KroppAudioEvents[K]) => void>();
    engine.on(event, listener);
    return listener;
  }

  it('announces that it is ready to listeners added after creating it', async () => {
    engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    const ready = listen('engine:ready');
    await Promise.resolve();
    expect(ready).toHaveBeenCalledTimes(1);
  });

  it('announces its destruction once', () => {
    const destroyed = listen('engine:destroy');
    engine.destroy();
    engine.destroy();
    expect(destroyed).toHaveBeenCalledTimes(1);
  });

  it('stops calling a listener removed with off', () => {
    const listener = listen('track:removed');
    engine.off('track:removed', listener);
    engine.removeTrack(track.id);
    expect(listener).not.toHaveBeenCalled();
  });

  it('calls a once listener a single time', () => {
    const listener = vi.fn();
    engine.once('edit:undo', listener);
    engine.undo();
    engine.redo();
    engine.undo();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it.each(['cut', 'trim'] as const)('emits edit:%s once the edit is complete', (edit) => {
    track.addSelection(1000, 2000);
    track.addSelection(3000, 4000);
    const seen = vi.fn();
    engine.on(`edit:${edit}`, (payload) => {
      seen(payload, engine.canUndo(), track.getSelectedRegions(), engine.getTimeline().durationMs);
    });

    track[edit]();

    const regions = [
      expect.objectContaining({ startMs: 1000, endMs: 2000 }),
      expect.objectContaining({ startMs: 3000, endMs: 4000 }),
    ];
    expect(seen).toHaveBeenCalledTimes(1);
    expect(seen).toHaveBeenCalledWith(
      { trackId: track.id, regions },
      true,
      [],
      edit === 'cut' ? 8000 : 2000,
    );
  });

  it('emits nothing when a cut changes nothing', () => {
    const cut = listen('edit:cut');
    track.cut();
    track.setSelection(50000, 60000);
    track.cut();
    expect(cut).not.toHaveBeenCalled();
  });

  it('emits track:added and then edit:split when splitting', () => {
    const order: string[] = [];
    engine.on('track:added', () => order.push('track:added'));
    engine.on('edit:split', (payload) => order.push(`edit:split ${JSON.stringify(payload)}`));
    engine.getTimeline().playheadMs = 4000;

    engine.splitAtPlayhead(track.id);

    expect(order).toEqual([
      'track:added',
      `edit:split ${JSON.stringify({ trackId: track.id, timeMs: 4000 })}`,
    ]);
  });

  describe('selection', () => {
    it('reports the changed region and the whole selection', () => {
      const changed = listen('selection:changed');
      const allChanged = listen('selections:changed');

      track.setSelection(1000, 2000);
      track.addSelection(3000, 4000);

      const [first, second] = track.getSelectedRegions();
      expect(changed.mock.calls).toEqual([
        [{ trackId: track.id, region: first }],
        [{ trackId: track.id, region: second }],
      ]);
      expect(allChanged).toHaveBeenLastCalledWith({ trackId: track.id, regions: [first, second] });
    });

    it('reports regions that are updated or moved', () => {
      track.setSelection(1000, 2000);
      const [region] = track.getSelectedRegions();
      const changed = listen('selection:changed');

      track.regions.updateRegion(region.id, { endMs: 3000 });
      track.regions.moveRegion(region.id, 500);

      expect(changed).toHaveBeenCalledTimes(2);
      expect(changed).toHaveBeenLastCalledWith({ trackId: track.id, region });
    });

    it('reports a cleared selection once', () => {
      track.setSelection(1000, 2000);
      const changed = listen('selection:changed');
      const allChanged = listen('selections:changed');
      const cleared = listen('selections:cleared');

      track.clearSelections();
      track.clearSelections();

      expect(changed.mock.calls).toEqual([[{ trackId: track.id, region: null }]]);
      expect(allChanged.mock.calls).toEqual([[{ trackId: track.id, regions: [] }]]);
      expect(cleared.mock.calls).toEqual([[{ trackId: track.id }]]);
    });

    it('reports a region removed from the selection', () => {
      track.addSelection(1000, 2000);
      track.addSelection(3000, 4000);
      const [first, second] = track.getSelectedRegions();
      const changed = listen('selection:changed');
      const cleared = listen('selections:cleared');

      track.regions.removeRegion(second.id);
      expect(changed).toHaveBeenLastCalledWith({ trackId: track.id, region: first });
      expect(cleared).not.toHaveBeenCalled();

      track.regions.removeRegion(first.id);
      expect(changed).toHaveBeenLastCalledWith({ trackId: track.id, region: null });
      expect(cleared).toHaveBeenCalledTimes(1);
    });

    it('ignores markers', () => {
      const changed = listen('selection:changed');
      const marker = track.regions.createRegion(1000, 1000, 'marker');
      track.regions.moveRegion(marker.id, 500);
      track.regions.removeRegion(marker.id);
      expect(changed).not.toHaveBeenCalled();
    });
  });

  describe('track:changed', () => {
    it.each<[string, (track: Track) => void]>([
      ['name', (track) => (track.name = 'Voice')],
      ['volume', (track) => (track.volume = 0.5)],
      ['pan', (track) => (track.pan = -1)],
      ['mute', (track) => (track.muted = true)],
      ['solo', (track) => (track.solo = true)],
      ['offset', (track) => track.setOffset(1000)],
      ['clip', (track) => track.setClip(new Clip(createMockAudioBuffer({ length: 10 })))],
      ['removed clip', (track) => track.removeClip()],
      ['new marker', (track) => track.regions.createRegion(1000, 1000, 'marker')],
      ['selection', (track) => track.setSelection(1000, 2000)],
      ['effects', (track) => track.addEffect('gain')],
    ])('reports a change of %s', (_name, change) => {
      const changed = listen('track:changed');
      change(track);
      expect(changed).toHaveBeenCalledWith({ track });
    });

    it('reports a marker that is updated, moved or removed', () => {
      const marker = track.regions.createRegion(1000, 1000, 'marker');
      const changed = listen('track:changed');

      track.regions.updateRegion(marker.id, { label: 'Chorus' });
      track.regions.moveRegion(marker.id, 500);
      track.regions.removeRegion(marker.id);
      track.regions.removeRegion(marker.id);

      expect(changed).toHaveBeenCalledTimes(3);
    });

    it('reports a selection when it is already complete', () => {
      const selections: number[] = [];
      engine.on('track:changed', () => selections.push(track.getSelectedRegions().length));

      track.setSelection(1000, 2000);
      track.setSelection(3000, 4000);
      track.clearSelections();

      expect(selections).toEqual([1, 1, 0]);
    });

    it('reports the new clip when the timeline already has its duration', () => {
      track.setSelection(0, 4000);
      const durations: number[] = [];
      engine.on('track:changed', () => durations.push(engine.getTimeline().durationMs));

      track.cut();

      expect(new Set(durations)).toEqual(new Set([6000]));
    });

    it('ignores tracks that are not in the engine', () => {
      const changed = listen('track:changed');
      engine.addTrack(new Clip(createMockAudioBuffer({ length: 10 })));
      expect(changed).not.toHaveBeenCalled();

      engine.removeTrack(track.id);
      track.volume = 0.5;
      expect(changed).not.toHaveBeenCalled();
    });
  });

  describe('track:count-high', () => {
    const addTrack = () =>
      engine.addTrack(new Clip(createMockAudioBuffer({ length: 10, sampleRate: 1000 })));

    function addTracksUntil(count: number) {
      while (engine.getAllTracks().length < count) addTrack();
    }

    it('is emitted once when the tracks pass the recommended number', () => {
      const countHigh = listen('track:count-high');

      addTracksUntil(16);
      expect(countHigh).not.toHaveBeenCalled();

      addTracksUntil(20);
      expect(countHigh.mock.calls).toEqual([[{ count: 17, recommendedMax: 16 }]]);
      expect(engine.getAllTracks()).toHaveLength(20);
    });

    it('is emitted after everything else about the track', () => {
      addTracksUntil(16);
      const events: string[] = [];
      for (const event of ['track:added', 'edit:split', 'track:count-high'] as const) {
        engine.on(event, () => events.push(event));
      }

      engine.getTimeline().playheadMs = 5000;
      engine.splitAtPlayhead(track.id);

      expect(events).toEqual(['track:added', 'edit:split', 'track:count-high']);
    });

    it('is not repeated when undoing and redoing', () => {
      addTracksUntil(17);
      const countHigh = listen('track:count-high');

      engine.undo();
      engine.redo();
      engine.removeTrack(track.id);
      engine.undo();

      expect(engine.getAllTracks()).toHaveLength(17);
      expect(countHigh).not.toHaveBeenCalled();
    });

    it('is emitted again when a track is added after going back to the recommended number', () => {
      addTracksUntil(17);
      const countHigh = listen('track:count-high');

      engine.removeTrack(track.id);
      addTrack();

      expect(countHigh).toHaveBeenCalledTimes(1);
    });
  });

  it('emits timeline:changed when the zoom, scroll, playhead or duration change', () => {
    const changed = listen('timeline:changed');
    const timeline = engine.getTimeline();

    timeline.zoom = 100;
    timeline.scrollMs = 500;
    engine.seek(2000);
    expect(changed).toHaveBeenCalledTimes(3);

    engine.removeTrack(track.id);
    expect(changed).toHaveBeenCalledTimes(4);
  });
});
