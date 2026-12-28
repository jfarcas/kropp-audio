import {
  Clip,
  KroppAudioEngine,
  MediaAudio,
  type Track,
  type TrackOptions,
} from '@kropp-audio/core';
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

  /** The colours of a part of the canvas, one after another. */
  function pixelsIn(x: number, y: number, width: number, height: number): string[] {
    const colors: string[] = [];
    for (let row = 0; row < height; row++) {
      for (let column = 0; column < width; column++) {
        colors.push(pixelAt(x + column, y + row).join());
      }
    }
    return colors;
  }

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
      ['a fade changes', (track) => track.setFadeIn(500)],
      [
        'the fades of the selections change',
        (track) =>
          track.setRangeFades([{ startMs: 0, endMs: 500, direction: 'in', curve: 'linear' }]),
      ],
      ['an automation point is added', (track) => track.addVolumePoint(500, 0.5)],
      ['the mouse edits something else', () => (renderer.editMode = 'pan')],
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

    it('draws long audio that is not decoded with the peaks it was given', () => {
      const minute = 60_000;
      const durationMs = 130 * minute;
      const peaksPerMinute = 600;
      const loudFromMinute = 60;
      const audio = new MediaAudio(new Audio(), {
        peaks: [new Float32Array(130 * peaksPerMinute).fill(1, loudFromMinute * peaksPerMinute)],
        samplesPerPeak: (60 * SAMPLE_RATE) / peaksPerMinute,
        durationMs,
        sampleRate: SAMPLE_RATE,
        channels: 1,
      });
      addTrack(new Clip(audio));
      const timeline = engine.getTimeline();

      timeline.zoomToFit(400);
      renderer.render();
      expect(pixelAtTime(50 * minute, FIRST_LANE_Y - 20)).toEqual(BACKGROUND);
      expect(pixelAtTime(70 * minute, FIRST_LANE_Y - 20)).toEqual(FIRST_TRACK);
      expect(pixelAtTime(129 * minute, FIRST_LANE_Y - 20)).toEqual(FIRST_TRACK);

      timeline.zoom = 100;
      timeline.scrollMs = 60 * minute - 1_000;
      renderer.render();
      expect(pixelAtTime(60 * minute - 200, FIRST_LANE_Y - 20)).toEqual(BACKGROUND);
      expect(pixelAtTime(60 * minute + 200, FIRST_LANE_Y - 20)).toEqual(FIRST_TRACK);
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

  describe('marker names', () => {
    const LANE_BOTTOM = RULER_HEIGHT + TRACK_HEIGHT - 1;
    const NAME_HEIGHT = 15;
    /** The letters are almost white, and nothing else in these tracks is. */
    const hasText = (colors: string[]) =>
      colors.some((color) => color.split(',').every((channel) => Number(channel) > 170));
    const addMarker = (track: Track, timeMs: number, name?: string) =>
      track.regions.createRegion(timeMs, timeMs, 'marker', name);
    /** The strip at the bottom of the first lane where the names are, between two times. */
    const namesBetween = (startMs: number, endMs: number) => {
      const x = renderer.getXFromTime(startMs);
      const width = renderer.getXFromTime(endMs) - x;
      return pixelsIn(x, LANE_BOTTOM - NAME_HEIGHT, width, NAME_HEIGHT);
    };
    const draw = () => renderer.render();

    it('are written next to the line, over a dark background that hides the waveform', () => {
      addMarker(addTrack(createClip({ durationMs: 4_000 })), 1_000, 'Chorus');
      draw();

      const name = namesBetween(1_050, 1_350);
      expect(hasText(name)).toBe(true);
      expect(name).not.toContain(FIRST_TRACK.join());
      expect(pixelAtTime(1_200, FIRST_LANE_Y)).toEqual(FIRST_TRACK);
      expect(new Set(namesBetween(700, 990))).toEqual(new Set([FIRST_TRACK.join()]));
    });

    it('are not drawn for a marker without one', () => {
      const track = addTrack(createSilentClip());
      const marker = addMarker(track, 500);
      draw();
      expect(new Set(namesBetween(530, 1_500))).toEqual(new Set([BACKGROUND.join()]));

      track.regions.updateRegion(marker.id, { label: 'Verse' });
      draw();
      expect(hasText(namesBetween(530, 1_500))).toBe(true);
    });

    it('are drawn over a selection', () => {
      const track = addTrack(createSilentClip());
      addMarker(track, 500, 'Chorus');
      track.setSelection(400, 1_500);
      draw();

      expect(hasText(namesBetween(530, 800))).toBe(true);
      expect(namesBetween(530, 800)).not.toContain(SELECTION.join());
    });

    it('are cut before the next marker', () => {
      const track = addTrack(createSilentClip());
      const long = addMarker(track, 500, 'A very long name for a marker');
      addMarker(track, 1_000, 'Next');
      draw();
      const next = namesBetween(1_000, 1_900);
      expect(hasText(namesBetween(530, 990))).toBe(true);

      track.regions.removeRegion(long.id);
      draw();

      expect(namesBetween(1_000, 1_900)).toEqual(next);
    });

    it('are hidden when there is no room before the next marker', () => {
      const track = addTrack(createSilentClip());
      addMarker(track, 500, 'Verse');
      addMarker(track, 600, 'Chorus');
      draw();

      expect(new Set(namesBetween(530, 590))).toEqual(new Set([BACKGROUND.join()]));
      expect(hasText(namesBetween(630, 1_000))).toBe(true);
    });

    it('are drawn once when two markers are at the same time', () => {
      const track = addTrack(createSilentClip());
      addMarker(track, 500, 'Verse');
      addMarker(track, 500);
      draw();
      expect(hasText(namesBetween(530, 1_000))).toBe(true);
      const verse = namesBetween(530, 1_000);

      addMarker(track, 500, 'Verse');
      draw();
      expect(namesBetween(530, 1_000)).toEqual(verse);
    });

    it('leave the handles of the fades visible', () => {
      const HANDLES_HEIGHT = 13;
      const track = addTrack(createSilentClip());
      const topOfLane = () =>
        pixelsIn(HEADER_WIDTH + 5, RULER_HEIGHT, 200, HANDLES_HEIGHT).join(' ');
      const marker = addMarker(track, 0);
      draw();
      const before = topOfLane();

      track.regions.updateRegion(marker.id, { label: 'Start of the recording' });
      draw();

      expect(topOfLane()).toBe(before);
    });

    it('stay inside the lane while they scroll out of view', () => {
      const track = addTrack(createClip({ durationMs: 10_000 }));
      const y = LANE_BOTTOM - NAME_HEIGHT;
      const header = () => pixelsIn(HEADER_WIDTH - 60, y, 60, NAME_HEIGHT);
      engine.getTimeline().scrollMs = 1_200;
      draw();
      const headerBefore = header();
      addMarker(track, 1_000, 'A very long name for a marker');
      draw();

      expect(header()).toEqual(headerBefore);
      expect(hasText(namesBetween(1_210, 1_500))).toBe(true);
    });
  });

  describe('fades', () => {
    /** Height in the first lane of a level, from 0 at the bottom to 1 at the top. */
    const yOfLevel = (level: number) => RULER_HEIGHT + (1 - level) * (TRACK_HEIGHT - 1);
    const isShaded = (timeMs: number, level: number) => {
      const [red, green] = pixelAtTime(timeMs, yOfLevel(level));
      return red < FIRST_TRACK[0] && green < FIRST_TRACK[1];
    };

    it('shades what is above the curve, only during the fade', () => {
      const track = addTrack();
      track.setFadeIn(1_000);
      track.setFadeOut(500);
      renderer.render();

      expect([isShaded(500, 0.6), isShaded(500, 0.4)]).toEqual([true, false]);
      expect([isShaded(1_750, 0.6), isShaded(1_750, 0.4)]).toEqual([true, false]);
      expect([isShaded(1_250, 0.6), isShaded(1_250, 0.95)]).toEqual([false, false]);
    });

    it.each([
      ['linear', 500, 0.5],
      ['exponential', 500, 0.25],
      ['s-curve', 250, 0.15],
    ] as const)('draws the shape of a %s curve', (curve, timeMs, level) => {
      const track = addTrack();
      track.setFadeIn(1_000, curve);
      track.setFadeOut(1_000, curve);
      renderer.render();

      for (const time of [timeMs, 2_000 - timeMs]) {
        expect(isShaded(time, level + 0.1)).toBe(true);
        expect(isShaded(time, level - 0.1)).toBe(false);
      }
    });

    it('follows the offset, the scroll and the zoom', () => {
      const track = addTrack();
      track.setFadeIn(1_000);
      track.setOffset(1_000);
      Object.assign(engine.getTimeline(), { zoom: 200, scrollMs: 1_200 });
      renderer.render();

      expect([isShaded(1_500, 0.6), isShaded(1_500, 0.4)]).toEqual([true, false]);
      expect(isShaded(2_100, 0.6)).toBe(false);
    });

    it('is as long as the clip when it is longer', () => {
      addTrack().setFadeIn(8_000);
      renderer.render();

      expect([isShaded(1_000, 0.6), isShaded(1_000, 0.4)]).toEqual([true, false]);
    });

    it('draws the ones of the selections in their place', () => {
      const track = addTrack();
      track.setSelection(200, 800);
      track.fadeSelections('in', 'exponential');
      track.setSelection(1_200, 1_800);
      track.fadeSelections('out');
      track.clearSelections();
      renderer.render();

      expect([isShaded(500, 0.35), isShaded(500, 0.15)]).toEqual([true, false]);
      expect([isShaded(1_500, 0.6), isShaded(1_500, 0.4)]).toEqual([true, false]);
      expect([100, 1_000, 1_900].filter((timeMs) => isShaded(timeMs, 0.6))).toEqual([]);
    });

    it('draws a handle at the end of the fade in and at the start of the fade out', () => {
      const HANDLE = [255, 255, 255];
      const handleY = RULER_HEIGHT + 6;
      const track = addTrack();
      renderer.render();
      expect(pixelAtTime(60, handleY)).toEqual(HANDLE);
      expect(pixelAtTime(1_940, handleY)).toEqual(HANDLE);

      track.setFadeIn(700);
      track.setFadeOut(500);
      renderer.render();
      expect(pixelAtTime(700, handleY)).toEqual(HANDLE);
      expect(pixelAtTime(1_500, handleY)).toEqual(HANDLE);
      expect(pixelAtTime(60, handleY)).not.toEqual(HANDLE);
    });

    it('draws no handles when there is no audio', () => {
      const track = addTrack();
      track.setSelection(0, 2_000);
      track.cut();
      renderer.render();

      expect(pixelAtTime(60, RULER_HEIGHT + 6)).toEqual(BACKGROUND);
    });
  });

  describe('automation', () => {
    const MARGIN = 18;
    const RANGE_HEIGHT = TRACK_HEIGHT - 1 - 2 * MARGIN;
    /** `ratio` goes from 0 at the top of the scale to 1 at the bottom. */
    const yAt = (ratio: number) => RULER_HEIGHT + MARGIN + ratio * RANGE_HEIGHT;
    const yOfVolume = (volume: number) => yAt((2 - volume) / 2);
    const yOfPan = (pan: number) => yAt((pan + 1) / 2);
    const isLine = (timeMs: number, y: number) =>
      pixelAtTime(timeMs, y).join() !== FIRST_TRACK.join();

    it.each([
      ['volume', yOfVolume],
      ['pan', yOfPan],
    ] as const)('draws the %s line of a track with points, whatever the mouse edits', (parameter, yOf) => {
      const track = addTrack();
      track[`${parameter}AutomationPoints`].addPoints([
        { timeMs: 500, value: 0 },
        { timeMs: 1_500, value: 1 },
      ]);

      for (const editMode of ['selection', parameter] as const) {
        renderer.editMode = editMode;
        renderer.render();

        expect(isLine(250, yOf(0))).toBe(true);
        expect(isLine(1_000, yOf(0.5))).toBe(true);
        expect(isLine(1_750, yOf(1))).toBe(true);
        expect(isLine(1_000, yOf(1))).toBe(false);
        expect(isLine(1_000, yOf(0))).toBe(false);
      }
    });

    it('draws nothing without points while the mouse edits the selection', () => {
      addTrack();
      renderer.render();

      expect(isLine(1_000, yOfVolume(1))).toBe(false);
    });

    it.each([
      ['volume', yOfVolume(1)],
      ['pan', yOfPan(0)],
    ] as const)('draws a flat neutral %s line in every track with audio', (editMode, y) => {
      createRenderer({ editMode });
      addTrack();
      addTrack();
      const empty = addTrack();
      empty.setSelection(0, 2_000);
      empty.cut();
      renderer.render();

      for (const timeMs of [100, 1_000, 1_900]) {
        expect(isLine(timeMs, y)).toBe(true);
        expect(isLine(timeMs, y + TRACK_HEIGHT)).toBe(true);
        expect(pixelAtTime(timeMs, y + 2 * TRACK_HEIGHT)).toEqual(BACKGROUND);
      }
      expect(pixelAtTime(2_100, y)).toEqual(BACKGROUND);
    });

    it('only draws the line that the mouse edits', () => {
      const track = addTrack();
      track.addVolumePoint(0, 0);
      track.addPanPoint(0, -1);

      renderer.editMode = 'volume';
      renderer.render();

      expect(isLine(1_000, yOfVolume(0))).toBe(true);
      expect(isLine(1_000, yOfPan(-1))).toBe(false);
    });

    it('draws the value of a single point along all the clip', () => {
      addTrack().addVolumePoint(1_000, 0.5);
      renderer.render();

      expect(isLine(100, yOfVolume(0.5))).toBe(true);
      expect(isLine(1_900, yOfVolume(0.5))).toBe(true);
    });

    it('draws the interpolation', () => {
      const automation = addTrack().volumeAutomationPoints;
      automation.addPoints([
        { timeMs: 0, value: 2 },
        { timeMs: 2_000, value: 0 },
      ]);
      const atQuarter = () =>
        [2, 1.69, 1.5].map((value) => {
          return isLine(500, yOfVolume(value));
        });

      renderer.render();
      expect(atQuarter()).toEqual([false, false, true]);
      automation.setInterpolation('smooth');
      renderer.render();
      expect(atQuarter()).toEqual([false, true, false]);
      automation.setInterpolation('step');
      renderer.render();
      expect(atQuarter()).toEqual([true, false, false]);
    });

    it('follows the offset, the scroll and the zoom', () => {
      const track = addTrack();
      track.volumeAutomationPoints.addPoints([
        { timeMs: 0, value: 0 },
        { timeMs: 2_000, value: 2 },
      ]);
      track.setOffset(1_000);
      Object.assign(engine.getTimeline(), { zoom: 200, scrollMs: 1_500 });
      renderer.render();

      expect(isLine(2_000, yOfVolume(1))).toBe(true);
      expect(isLine(2_500, yOfVolume(1.5))).toBe(true);
      expect(isLine(2_500, yOfVolume(1))).toBe(false);
    });

    it('draws the points only while the mouse edits them', () => {
      addTrack().addVolumePoint(1_000, 1);
      const abovePoint = yOfVolume(1) - 5;

      renderer.render();
      expect(isLine(1_000, abovePoint)).toBe(false);
      renderer.editMode = 'volume';
      renderer.render();
      expect(isLine(1_000, abovePoint)).toBe(true);
    });
  });
});
