import { Clip, KroppAudioEngine, type Track, type TrackOptions } from '@kropp-audio/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Canvas2DRenderer } from '../canvas2d-renderer';
import type { RendererOptions } from '../types';

const BACKGROUND = [16, 32, 48];
const PLAYHEAD = [255, 0, 0];
const WAVE = [0, 200, 0];
const FIRST_TRACK = [200, 200, 0];
const SECOND_TRACK = [0, 200, 200];
const SELECTION = [0, 0, 200];

const HEADER_WIDTH = 100;
const RULER_HEIGHT = 30;
const TRACK_HEIGHT = 80;
const FIRST_LANE_Y = RULER_HEIGHT + TRACK_HEIGHT / 2;
const SECOND_LANE_Y = FIRST_LANE_Y + TRACK_HEIGHT;

const SAMPLE_RATE = 8_000;

const rgb = (color: number[]) => `rgb(${color.join(', ')})`;

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

/** Full volume from `loudFromMs` until the end, and silence before. */
function createClip({ durationMs = 2_000, loudFromMs = 0 } = {}): Clip {
  const length = (durationMs * SAMPLE_RATE) / 1000;
  const buffer = new AudioBuffer({ length, sampleRate: SAMPLE_RATE });
  buffer.getChannelData(0).fill(1, (loudFromMs * SAMPLE_RATE) / 1000);
  return new Clip(buffer);
}

const createSilentClip = () => createClip({ loudFromMs: 2_000 });

describe('Canvas2DRenderer in a real browser', () => {
  let container: HTMLDivElement;
  let engine: KroppAudioEngine;
  let renderer: Canvas2DRenderer;

  function createRenderer(options?: RendererOptions): void {
    renderer?.destroy();
    renderer = new Canvas2DRenderer(engine, container, {
      backgroundColor: rgb(BACKGROUND),
      playheadColor: rgb(PLAYHEAD),
      selectionColor: rgb(SELECTION),
      headerWidth: HEADER_WIDTH,
      timeRulerHeight: RULER_HEIGHT,
      trackHeight: TRACK_HEIGHT,
      ...options,
    });
  }

  beforeEach(() => {
    container = document.createElement('div');
    container.style.cssText = 'width: 600px; height: 300px';
    document.body.append(container);
    engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    engine.getTimeline().zoom = 100;
    createRenderer();
  });

  afterEach(() => {
    renderer.destroy();
    engine.destroy();
    container.remove();
  });

  function addTrack(clip = createClip(), options?: TrackOptions): Track {
    return engine.addTrack(clip, { name: 'Track', color: rgb(FIRST_TRACK), ...options });
  }

  function pixelAt(x: number, y: number): number[] {
    const context = renderer.getCanvas().getContext('2d');
    if (!context) throw new Error('Canvas has no 2D context');
    const scale = window.devicePixelRatio;
    return Array.from(context.getImageData(x * scale, y * scale, 1, 1).data.slice(0, 3));
  }

  const pixelAtTime = (timeMs: number, y: number) => pixelAt(renderer.getXFromTime(timeMs), y);

  it('paints the background and the playhead down to the bottom', () => {
    addTrack(createClip({ durationMs: 5_000 }));
    engine.seek(3_000);
    renderer.render();

    expect(pixelAtTime(3_000, 200)).toEqual(PLAYHEAD);
    expect(pixelAtTime(3_000, 299)).toEqual(PLAYHEAD);
    expect(pixelAtTime(4_000, 200)).toEqual(BACKGROUND);
  });

  describe('updates by itself', () => {
    const image = () => renderer.getCanvas().toDataURL();

    it('draws the state the engine has when it is created', async () => {
      addTrack();
      createRenderer();
      await nextFrame();

      expect(pixelAtTime(1_000, FIRST_LANE_Y)).toEqual(FIRST_TRACK);
    });

    it.each<[string, (track: Track) => void]>([
      ['a track is added', () => addTrack()],
      ['a track is removed', (track) => engine.removeTrack(track.id)],
      ['the tracks are reordered', (track) => engine.reorderTracks([track.id])],
      ['an edit is undone', () => engine.undo()],
      ['a track is renamed', (track) => (track.name = 'Voice')],
      ['the volume changes', (track) => (track.volume = 0.5)],
      ['a track is muted', (track) => (track.muted = true)],
      ['a track is soloed', (track) => (track.solo = true)],
      ['a track moves', (track) => track.setOffset(500)],
      ['the selection changes', (track) => track.setSelection(500, 1_000)],
      ['a marker is added', (track) => track.regions.createRegion(500, 500, 'marker')],
      ['the playhead moves', () => engine.seek(500)],
      ['the zoom changes', () => engine.getTimeline().zoomIn()],
      ['the view scrolls', () => (engine.getTimeline().scrollMs = 500)],
    ])('when %s', async (_name, change) => {
      addTrack(createClip(), { name: 'Other', color: rgb(SECOND_TRACK) });
      const track = addTrack();
      await nextFrame();
      const before = image();

      change(track);
      await nextFrame();
      const after = image();
      renderer.render();

      expect(after).not.toBe(before);
      expect(after).toBe(image());
    });

    it('when the selection is cut', async () => {
      const track = addTrack();
      track.setSelection(1_000, 2_000);
      track.cut();
      await nextFrame();

      expect(pixelAtTime(900, FIRST_LANE_Y)).toEqual(FIRST_TRACK);
      expect(pixelAtTime(1_100, FIRST_LANE_Y)).toEqual(BACKGROUND);
    });

    it('when it is resized', async () => {
      addTrack();
      renderer.resize(400, 300);
      await nextFrame();

      expect(pixelAtTime(1_000, FIRST_LANE_Y)).toEqual(FIRST_TRACK);
    });

    it('draws once per frame, however many changes there are', async () => {
      await nextFrame();
      const render = vi.spyOn(renderer, 'render');

      const track = addTrack();
      track.volume = 0.5;
      engine.seek(500);
      expect(render).not.toHaveBeenCalled();
      await nextFrame();
      await nextFrame();

      expect(render).toHaveBeenCalledTimes(1);
    });

    it('stops when it is destroyed', async () => {
      await nextFrame();
      const render = vi.spyOn(renderer, 'render');

      addTrack();
      renderer.destroy();
      addTrack();
      await nextFrame();

      expect(render).not.toHaveBeenCalled();
    });
  });

  describe('tracks', () => {
    it('draws each waveform in its own lane and colour', () => {
      addTrack();
      addTrack(createClip(), { color: rgb(SECOND_TRACK) });
      renderer.render();

      expect(pixelAtTime(1_000, FIRST_LANE_Y)).toEqual(FIRST_TRACK);
      expect(pixelAtTime(1_000, SECOND_LANE_Y)).toEqual(SECOND_TRACK);
      expect(pixelAtTime(1_000, SECOND_LANE_Y + TRACK_HEIGHT)).toEqual(BACKGROUND);
    });

    it('uses waveColor for a track without its own colour', () => {
      createRenderer({ waveColor: rgb(WAVE) });
      engine.addTrack(createClip());
      renderer.render();

      expect(pixelAtTime(1_000, FIRST_LANE_Y)).toEqual(WAVE);
    });

    it('draws a clip from its offset until its end', () => {
      addTrack().setOffset(1_000);
      renderer.render();

      expect(pixelAtTime(900, FIRST_LANE_Y)).toEqual(BACKGROUND);
      expect(pixelAtTime(1_100, FIRST_LANE_Y)).toEqual(FIRST_TRACK);
      expect(pixelAtTime(2_900, FIRST_LANE_Y)).toEqual(FIRST_TRACK);
      expect(pixelAtTime(3_100, FIRST_LANE_Y)).toEqual(BACKGROUND);
    });

    it('keeps each part of the waveform at its time with any zoom and scroll', () => {
      addTrack(createClip({ loudFromMs: 1_000 })).setOffset(1_000);
      const quietY = FIRST_LANE_Y + 20;

      for (const view of [
        { zoom: 100, scrollMs: 0 },
        { zoom: 200, scrollMs: 500 },
        { zoom: 1000, scrollMs: 1_800 },
      ]) {
        Object.assign(engine.getTimeline(), view);
        renderer.render();

        expect(pixelAtTime(1_950, quietY)).toEqual(BACKGROUND);
        expect(pixelAtTime(2_050, quietY)).toEqual(FIRST_TRACK);
      }
    });

    it('does not draw a scrolled clip over the header', () => {
      addTrack();
      renderer.render();
      const header = pixelAt(HEADER_WIDTH - 10, FIRST_LANE_Y + 20);

      engine.getTimeline().scrollMs = 500;
      renderer.render();

      expect(header).not.toEqual(FIRST_TRACK);
      expect(pixelAt(HEADER_WIDTH - 10, FIRST_LANE_Y + 20)).toEqual(header);
    });
  });

  describe('vertical scroll', () => {
    const LANES_HEIGHT = 300 - RULER_HEIGHT;

    it('shows the tracks that do not fit', () => {
      for (let i = 0; i < 4; i++) addTrack();
      addTrack(createClip(), { color: rgb(SECOND_TRACK) });
      renderer.scrollTop = 2 * TRACK_HEIGHT;
      renderer.render();

      expect(renderer.scrollTop).toBe(5 * TRACK_HEIGHT - LANES_HEIGHT);
      expect(pixelAtTime(1_000, 300 - TRACK_HEIGHT / 2)).toEqual(SECOND_TRACK);
    });

    it('keeps the ruler and the space above the headers in place', () => {
      for (let i = 0; i < 5; i++) addTrack();
      renderer.render();
      const rulerBefore = pixelAt(HEADER_WIDTH + 5, 5);

      renderer.scrollTop = TRACK_HEIGHT / 2;
      renderer.render();

      expect(pixelAt(HEADER_WIDTH + 5, 5)).toEqual(rulerBefore);
      expect(pixelAt(HEADER_WIDTH / 2, 5)).toEqual(BACKGROUND);
    });

    it('draws by itself when it changes', async () => {
      addTrack();
      addTrack(createClip(), { color: rgb(SECOND_TRACK) });
      for (let i = 0; i < 3; i++) addTrack();
      await nextFrame();
      renderer.scrollTop = TRACK_HEIGHT;
      await nextFrame();

      expect(pixelAtTime(1_000, FIRST_LANE_Y)).toEqual(SECOND_TRACK);
    });

    it('goes back when the tracks fit again', () => {
      const tracks = Array.from({ length: 5 }, () => addTrack());
      renderer.scrollTop = 100;
      for (const track of tracks.slice(2)) engine.removeTrack(track.id);

      expect(renderer.scrollTop).toBe(0);
    });

    it('is never negative', () => {
      for (let i = 0; i < 5; i++) addTrack();
      renderer.scrollTop = -50;

      expect(renderer.scrollTop).toBe(0);
    });

    it('finds the track at a height of the canvas', () => {
      const tracks = Array.from({ length: 5 }, () => addTrack());

      expect(renderer.getTrackFromY(RULER_HEIGHT - 1)).toBeUndefined();
      expect(renderer.getTrackFromY(RULER_HEIGHT)).toBe(tracks[0]);
      expect(renderer.getTrackFromY(SECOND_LANE_Y)).toBe(tracks[1]);

      renderer.scrollTop = TRACK_HEIGHT;
      expect(renderer.getTrackFromY(RULER_HEIGHT - 1)).toBeUndefined();
      expect(renderer.getTrackFromY(SECOND_LANE_Y)).toBe(tracks[2]);
    });
  });

  describe('header width', () => {
    it('places time zero after the header', () => {
      expect(renderer.getXFromTime(0)).toBe(HEADER_WIDTH);
      expect(renderer.getTimeFromX(HEADER_WIDTH + 100)).toBe(1_000);
    });

    it('can be zero, for pages with their own headers', () => {
      createRenderer({ headerWidth: 0 });
      addTrack();
      renderer.render();

      expect(renderer.getXFromTime(0)).toBe(0);
      expect(pixelAt(5, FIRST_LANE_Y)).toEqual(FIRST_TRACK);
    });

    it('moves the ruler ticks with the waveform', () => {
      addTrack();
      renderer.render();
      const tickY = RULER_HEIGHT - 10;

      expect(pixelAtTime(1_000, tickY)).not.toEqual(pixelAtTime(1_050, tickY));
    });

    it('hides the playhead when it is scrolled behind the header', () => {
      addTrack();
      engine.seek(500);
      engine.getTimeline().scrollMs = 1_000;
      renderer.render();

      expect(pixelAtTime(500, 200)).toEqual(BACKGROUND);
    });
  });

  describe('regions', () => {
    const regionY = FIRST_LANE_Y + 30;

    it('fills a selection with selectionColor in its lane, in clip time', () => {
      addTrack(createSilentClip());
      const second = addTrack(createSilentClip());
      second.setOffset(1_000);
      second.setSelection(500, 1_500);
      renderer.render();

      expect(pixelAtTime(2_000, regionY + TRACK_HEIGHT)).toEqual(SELECTION);
      expect(pixelAtTime(1_000, regionY + TRACK_HEIGHT)).toEqual(BACKGROUND);
      expect(pixelAtTime(2_000, regionY)).toEqual(BACKGROUND);
    });

    it('gives several selections a different border from a single one', () => {
      const track = addTrack(createSilentClip());
      track.setSelection(500, 1_000);
      renderer.render();
      const single = pixelAtTime(500, regionY);

      track.addSelection(1_500, 1_800);
      renderer.render();

      expect(pixelAtTime(500, regionY)).not.toEqual(single);
      expect(pixelAtTime(750, regionY)).toEqual(SELECTION);
    });

    it('draws a marker as a line at its time', () => {
      addTrack(createSilentClip()).regions.createRegion(1_000, 1_000, 'marker');
      renderer.render();

      expect(pixelAtTime(1_000, regionY)).not.toEqual(BACKGROUND);
      expect(pixelAtTime(1_050, regionY)).toEqual(BACKGROUND);
    });

    it('does not count a marker as a selection', () => {
      const track = addTrack(createSilentClip());
      track.setSelection(500, 1_000);
      renderer.render();
      const single = pixelAtTime(500, regionY);

      track.regions.createRegion(1_500, 1_500, 'marker');
      renderer.render();

      expect(pixelAtTime(500, regionY)).toEqual(single);
    });

    it('hides a marker that is scrolled out of view', () => {
      addTrack(createSilentClip()).regions.createRegion(500, 1_500, 'marker');
      engine.getTimeline().scrollMs = 1_000;
      renderer.render();

      expect(pixelAtTime(1_000, regionY)).toEqual(BACKGROUND);
    });
  });
});
