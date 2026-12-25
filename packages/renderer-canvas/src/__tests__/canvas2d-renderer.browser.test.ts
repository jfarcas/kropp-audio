import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Canvas2DRenderer, type RendererState } from '../canvas2d-renderer';
import type { TrackLaneData } from '../track-lane';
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

const rgb = (color: number[]) => `rgb(${color.join(', ')})`;

describe('Canvas2DRenderer in a real browser', () => {
  let container: HTMLDivElement;
  let renderer: Canvas2DRenderer;

  function createRenderer(options?: RendererOptions): void {
    renderer?.destroy();
    renderer = new Canvas2DRenderer(container, {
      backgroundColor: rgb(BACKGROUND),
      playheadColor: rgb(PLAYHEAD),
      waveColor: rgb(WAVE),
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
    createRenderer();
  });

  afterEach(() => {
    renderer.destroy();
    container.remove();
  });

  function track(overrides: Partial<TrackLaneData> = {}): TrackLaneData {
    return {
      trackId: 'track',
      trackName: 'Track',
      peaks: [new Float32Array(1000).fill(1)],
      durationMs: 2_000,
      regions: [],
      volume: 1,
      muted: false,
      solo: false,
      ...overrides,
    };
  }

  function region(startMs: number, endMs: number, type: 'selection' | 'marker' = 'selection') {
    return { id: `${type}-${startMs}`, startMs, endMs, isSelected: type === 'selection', type };
  }

  function render(state: Partial<RendererState>): void {
    renderer.setData({
      tracks: [],
      durationMs: 5_000,
      playheadMs: 5_000,
      scrollMs: 0,
      zoom: 100,
      isPlaying: false,
      ...state,
    });
    renderer.render();
  }

  function pixelAt(x: number, y: number): number[] {
    const context = renderer.getCanvas().getContext('2d');
    if (!context) throw new Error('Canvas has no 2D context');
    const scale = window.devicePixelRatio;
    return Array.from(context.getImageData(x * scale, y * scale, 1, 1).data.slice(0, 3));
  }

  const pixelAtTime = (timeMs: number, y: number) => pixelAt(renderer.getXFromTime(timeMs), y);

  it('paints the background and the playhead down to the bottom', () => {
    render({ playheadMs: 3_000 });

    expect(pixelAtTime(3_000, 100)).toEqual(PLAYHEAD);
    expect(pixelAtTime(3_000, 299)).toEqual(PLAYHEAD);
    expect(pixelAtTime(4_000, 100)).toEqual(BACKGROUND);
  });

  describe('tracks', () => {
    it('draws each waveform in its own lane and colour', () => {
      render({
        tracks: [
          track({ trackId: 'first', color: rgb(FIRST_TRACK) }),
          track({ trackId: 'second', color: rgb(SECOND_TRACK) }),
        ],
      });

      expect(pixelAtTime(1_000, FIRST_LANE_Y)).toEqual(FIRST_TRACK);
      expect(pixelAtTime(1_000, SECOND_LANE_Y)).toEqual(SECOND_TRACK);
      expect(pixelAtTime(1_000, SECOND_LANE_Y + TRACK_HEIGHT)).toEqual(BACKGROUND);
    });

    it('uses waveColor for a track without its own colour', () => {
      render({ tracks: [track()] });

      expect(pixelAtTime(1_000, FIRST_LANE_Y)).toEqual(WAVE);
    });

    it('draws a clip from its offset until its end', () => {
      render({ tracks: [track({ offsetMs: 1_000 })] });

      expect(pixelAtTime(900, FIRST_LANE_Y)).toEqual(BACKGROUND);
      expect(pixelAtTime(1_100, FIRST_LANE_Y)).toEqual(WAVE);
      expect(pixelAtTime(2_900, FIRST_LANE_Y)).toEqual(WAVE);
      expect(pixelAtTime(3_100, FIRST_LANE_Y)).toEqual(BACKGROUND);
    });

    it('keeps each part of the waveform at its time with any zoom and scroll', () => {
      const loudSecondHalf = new Float32Array(1000).fill(1, 500);
      const quietY = FIRST_LANE_Y + 20;

      for (const view of [
        { zoom: 100, scrollMs: 0 },
        { zoom: 200, scrollMs: 500 },
        { zoom: 1000, scrollMs: 1_800 },
      ]) {
        render({ ...view, tracks: [track({ offsetMs: 1_000, peaks: [loudSecondHalf] })] });

        expect(pixelAtTime(1_950, quietY)).toEqual(BACKGROUND);
        expect(pixelAtTime(2_050, quietY)).toEqual(WAVE);
      }
    });

    it('does not draw a scrolled clip over the header', () => {
      render({ tracks: [track()] });
      const header = pixelAt(HEADER_WIDTH - 10, FIRST_LANE_Y + 20);

      render({ tracks: [track()], scrollMs: 500 });

      expect(header).not.toEqual(WAVE);
      expect(pixelAt(HEADER_WIDTH - 10, FIRST_LANE_Y + 20)).toEqual(header);
    });
  });

  describe('header width', () => {
    it('places time zero after the header', () => {
      render({ scrollMs: 0 });

      expect(renderer.getXFromTime(0)).toBe(HEADER_WIDTH);
      expect(renderer.getTimeFromX(HEADER_WIDTH + 100)).toBe(1_000);
    });

    it('can be zero, for pages with their own headers', () => {
      createRenderer({ headerWidth: 0 });
      render({ tracks: [track()] });

      expect(renderer.getXFromTime(0)).toBe(0);
      expect(pixelAt(5, FIRST_LANE_Y)).toEqual(WAVE);
    });

    it('moves the ruler ticks with the waveform', () => {
      render({});
      const tickY = RULER_HEIGHT - 10;

      expect(pixelAtTime(1_000, tickY)).not.toEqual(pixelAtTime(1_050, tickY));
    });

    it('hides the playhead when it is scrolled behind the header', () => {
      render({ playheadMs: 500, scrollMs: 1_000 });

      expect(pixelAtTime(500, 200)).toEqual(BACKGROUND);
    });
  });

  describe('regions', () => {
    const silent = [new Float32Array(1000)];
    const regionY = FIRST_LANE_Y + 30;

    it('fills a selection with selectionColor in its lane, in clip time', () => {
      render({
        tracks: [
          track({ trackId: 'first', peaks: silent }),
          track({
            trackId: 'second',
            peaks: silent,
            offsetMs: 1_000,
            regions: [region(500, 1_500)],
          }),
        ],
      });

      expect(pixelAtTime(2_000, regionY + TRACK_HEIGHT)).toEqual(SELECTION);
      expect(pixelAtTime(1_000, regionY + TRACK_HEIGHT)).toEqual(BACKGROUND);
      expect(pixelAtTime(2_000, regionY)).toEqual(BACKGROUND);
    });

    it('gives several selections a different border from a single one', () => {
      const first = region(500, 1_000);
      render({ tracks: [track({ peaks: silent, regions: [first] })] });
      const single = pixelAtTime(500, regionY);

      render({ tracks: [track({ peaks: silent, regions: [first, region(1_500, 1_800)] })] });

      expect(pixelAtTime(500, regionY)).not.toEqual(single);
      expect(pixelAtTime(750, regionY)).toEqual(SELECTION);
    });

    it('draws a marker as a line at its time', () => {
      render({ tracks: [track({ peaks: silent, regions: [region(1_000, 1_000, 'marker')] })] });

      expect(pixelAtTime(1_000, regionY)).not.toEqual(BACKGROUND);
      expect(pixelAtTime(1_050, regionY)).toEqual(BACKGROUND);
    });

    it('does not count a marker as a selection', () => {
      const selection = region(500, 1_000);
      render({ tracks: [track({ peaks: silent, regions: [selection] })] });
      const single = pixelAtTime(500, regionY);

      render({
        tracks: [track({ peaks: silent, regions: [selection, region(1_500, 1_500, 'marker')] })],
      });

      expect(pixelAtTime(500, regionY)).toEqual(single);
    });

    it('hides a marker that is scrolled out of view', () => {
      render({
        scrollMs: 1_000,
        tracks: [track({ peaks: silent, regions: [region(500, 1_500, 'marker')] })],
      });

      expect(pixelAtTime(1_000, regionY)).toEqual(BACKGROUND);
    });
  });
});
