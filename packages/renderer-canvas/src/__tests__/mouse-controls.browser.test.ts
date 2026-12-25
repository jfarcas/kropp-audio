import { Clip, KroppAudioEngine, type Track } from '@kropp-audio/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Canvas2DRenderer } from '../canvas2d-renderer';
import type { RendererOptions } from '../types';

const SAMPLE_RATE = 8_000;
const HEADER_WIDTH = 100;
const RULER_HEIGHT = 30;
const TRACK_HEIGHT = 80;
const RULER_Y = RULER_HEIGHT / 2;
const FIRST_LANE_Y = RULER_HEIGHT + TRACK_HEIGHT / 2;
const SECOND_LANE_Y = FIRST_LANE_Y + TRACK_HEIGHT;
const BELOW_LANES_Y = SECOND_LANE_Y + TRACK_HEIGHT;

describe('mouse controls', () => {
  let container: HTMLDivElement;
  let engine: KroppAudioEngine;
  let renderer: Canvas2DRenderer;
  let first: Track;
  let second: Track;

  function createRenderer(options?: RendererOptions): void {
    renderer?.destroy();
    renderer = new Canvas2DRenderer(engine, container, {
      headerWidth: HEADER_WIDTH,
      timeRulerHeight: RULER_HEIGHT,
      trackHeight: TRACK_HEIGHT,
      ...options,
    });
  }

  function addTrack(): Track {
    const length = 2 * SAMPLE_RATE;
    return engine.addTrack(new Clip(new AudioBuffer({ length, sampleRate: SAMPLE_RATE })));
  }

  beforeEach(() => {
    container = document.createElement('div');
    container.style.cssText = 'width: 600px; height: 300px';
    document.body.append(container);
    engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    engine.getTimeline().zoom = 100;
    createRenderer();
    first = addTrack();
    second = addTrack();
  });

  afterEach(() => {
    renderer.destroy();
    engine.destroy();
    container.remove();
  });

  type MouseInit = MouseEventInit & WheelEventInit;

  function eventAt(type: string, x: number, y: number, init?: MouseInit): MouseEvent {
    const { left, top } = renderer.getCanvas().getBoundingClientRect();
    const EventType = type === 'wheel' ? WheelEvent : MouseEvent;
    return new EventType(type, {
      bubbles: true,
      cancelable: true,
      clientX: left + x,
      clientY: top + y,
      ...init,
    });
  }

  const press = (timeMs: number, y: number, init?: MouseInit) =>
    renderer
      .getCanvas()
      .dispatchEvent(eventAt('mousedown', renderer.getXFromTime(timeMs), y, init));

  /** On the document, because the pointer can leave the canvas during a drag. */
  const moveTo = (timeMs: number, y: number, init?: MouseInit) =>
    document.dispatchEvent(
      eventAt('mousemove', renderer.getXFromTime(timeMs), y, { buttons: 1, ...init }),
    );

  const release = (timeMs: number, y: number) =>
    document.dispatchEvent(eventAt('mouseup', renderer.getXFromTime(timeMs), y));

  function drag(fromMs: number, toMs: number, y: number, init?: MouseInit): void {
    press(fromMs, y, init);
    moveTo((fromMs + toMs) / 2, y);
    moveTo(toMs, y);
    release(toMs, y);
  }

  function click(timeMs: number, y: number, init?: MouseInit): void {
    press(timeMs, y, init);
    release(timeMs, y);
  }

  function wheel(x: number, init: MouseInit): MouseEvent {
    const event = eventAt('wheel', x, FIRST_LANE_Y, init);
    renderer.getCanvas().dispatchEvent(event);
    return event;
  }

  const selectionOf = (track: Track) =>
    track.getSelectedRegions().map(({ startMs, endMs }) => [startMs, endMs]);

  describe('dragging over a waveform', () => {
    it('selects that part of the track under the pointer', () => {
      drag(500, 1_500, SECOND_LANE_Y);

      expect(selectionOf(second)).toEqual([[500, 1_500]]);
      expect(selectionOf(first)).toEqual([]);
    });

    it('selects from right to left too', () => {
      drag(1_500, 500, FIRST_LANE_Y);

      expect(selectionOf(first)).toEqual([[500, 1_500]]);
    });

    it('selects in clip time when the clip has an offset', () => {
      second.setOffset(1_000);
      drag(1_500, 2_500, SECOND_LANE_Y);

      expect(selectionOf(second)).toEqual([[500, 1_500]]);
    });

    it('limits the selection to the clip', () => {
      first.setOffset(500);
      drag(1_000, 4_000, FIRST_LANE_Y);
      expect(selectionOf(first)).toEqual([[500, 2_000]]);

      first.clearSelections();
      drag(1_000, 0, FIRST_LANE_Y);
      expect(selectionOf(first)).toEqual([[0, 500]]);
    });

    it('selects nothing where there is no clip', () => {
      drag(3_000, 4_000, FIRST_LANE_Y);
      expect(selectionOf(first)).toEqual([]);

      press(3_000, FIRST_LANE_Y);
      moveTo(1_000, FIRST_LANE_Y);
      moveTo(3_500, FIRST_LANE_Y);
      release(3_500, FIRST_LANE_Y);
      expect(selectionOf(first)).toEqual([]);
    });

    it('replaces the selection of every track', () => {
      first.setSelection(100, 200);
      second.setSelection(100, 200);
      drag(500, 1_500, SECOND_LANE_Y);

      expect(selectionOf(first)).toEqual([]);
      expect(selectionOf(second)).toEqual([[500, 1_500]]);
    });

    it.each(['ctrlKey', 'metaKey'])('adds to the selection with %s', (key) => {
      first.setSelection(100, 200);
      second.setSelection(100, 200);
      drag(500, 1_500, SECOND_LANE_Y, { [key]: true });

      expect(selectionOf(first)).toEqual([[100, 200]]);
      expect(selectionOf(second)).toEqual([
        [100, 200],
        [500, 1_500],
      ]);
    });

    it('does not move the playhead', () => {
      drag(500, 1_500, FIRST_LANE_Y);

      expect(engine.getTimeline().playheadMs).toBe(0);
    });

    it('ends when the button was released outside the window', () => {
      press(500, FIRST_LANE_Y);
      moveTo(1_000, FIRST_LANE_Y);
      moveTo(1_500, FIRST_LANE_Y, { buttons: 0 });
      moveTo(1_800, FIRST_LANE_Y);

      expect(selectionOf(first)).toEqual([[500, 1_000]]);
    });

    it('ignores the other mouse buttons', () => {
      drag(500, 1_500, FIRST_LANE_Y, { button: 2 });

      expect(selectionOf(first)).toEqual([]);
    });

    it('does nothing from a track header', () => {
      drag(-500, 1_500, FIRST_LANE_Y);

      expect(selectionOf(first)).toEqual([]);
    });
  });

  describe('dragging a region', () => {
    beforeEach(() => first.setSelection(500, 1_000));

    it('moves its start', () => {
      drag(500, 300, FIRST_LANE_Y);

      expect(selectionOf(first)).toEqual([[300, 1_000]]);
    });

    it('moves its end', () => {
      drag(1_000, 1_300, FIRST_LANE_Y);

      expect(selectionOf(first)).toEqual([[500, 1_300]]);
    });

    it('moves the edge as far as the pointer, wherever it was grabbed', () => {
      drag(1_040, 1_340, FIRST_LANE_Y);

      expect(selectionOf(first)).toEqual([[500, 1_300]]);
    });

    it('keeps the edges in order and inside the clip', () => {
      drag(500, 1_500, FIRST_LANE_Y);
      expect(selectionOf(first)).toEqual([[999, 1_000]]);

      first.setSelection(500, 1_000);
      drag(1_000, 4_000, FIRST_LANE_Y);
      expect(selectionOf(first)).toEqual([[500, 2_000]]);
    });

    it('moves all of it from the middle', () => {
      drag(750, 1_050, FIRST_LANE_Y);

      expect(selectionOf(first)).toEqual([[800, 1_300]]);
    });

    it('keeps its length at the ends of the clip', () => {
      drag(750, 3_000, FIRST_LANE_Y);
      expect(selectionOf(first)).toEqual([[1_500, 2_000]]);

      drag(1_750, -500, FIRST_LANE_Y);
      expect(selectionOf(first)).toEqual([[0, 500]]);
    });

    it('keeps the other selected regions', () => {
      first.addSelection(1_500, 1_800);
      drag(750, 850, FIRST_LANE_Y);

      expect(selectionOf(first)).toEqual([
        [600, 1_100],
        [1_500, 1_800],
      ]);
    });

    it('acts on the track under the pointer', () => {
      second.setSelection(500, 1_000);
      drag(1_000, 1_300, SECOND_LANE_Y);

      expect(selectionOf(first)).toEqual([[500, 1_000]]);
      expect(selectionOf(second)).toEqual([[500, 1_300]]);
    });
  });

  describe('clicking', () => {
    it('moves the playhead without leaving an empty selection', () => {
      click(1_200, FIRST_LANE_Y);

      expect(engine.getTimeline().playheadMs).toBe(1_200);
      expect(first.regions.getAllRegions()).toEqual([]);
    });

    it('counts as a click when the pointer moves less than 3 pixels', () => {
      press(1_200, FIRST_LANE_Y);
      moveTo(1_220, FIRST_LANE_Y);
      release(1_220, FIRST_LANE_Y);

      expect(engine.getTimeline().playheadMs).toBe(1_200);
      expect(first.regions.getAllRegions()).toEqual([]);
    });

    it('clears the selection of every track outside the regions', () => {
      first.setSelection(100, 500);
      second.setSelection(100, 500);
      click(1_200, FIRST_LANE_Y);

      expect(selectionOf(first)).toEqual([]);
      expect(selectionOf(second)).toEqual([]);
    });

    it('keeps the selection with Ctrl', () => {
      first.setSelection(100, 500);
      click(1_200, FIRST_LANE_Y, { ctrlKey: true });

      expect(selectionOf(first)).toEqual([[100, 500]]);
      expect(engine.getTimeline().playheadMs).toBe(1_200);
    });

    it('deselects only the region under the pointer, and leaves the playhead', () => {
      first.setSelection(100, 500);
      first.addSelection(1_000, 1_500);
      click(1_200, FIRST_LANE_Y);

      expect(selectionOf(first)).toEqual([[100, 500]]);
      expect(engine.getTimeline().playheadMs).toBe(0);
    });

    it('leaves markers alone', () => {
      first.regions.createRegion(1_000, 1_000, 'marker');
      click(1_000, FIRST_LANE_Y);

      expect(first.regions.getAllRegions()).toHaveLength(1);
      expect(engine.getTimeline().playheadMs).toBe(1_000);
    });

    it.each([
      ['the ruler', RULER_Y],
      ['the space below the tracks', BELOW_LANES_Y],
    ])('moves the playhead from %s', (_name, y) => {
      click(1_200, y);

      expect(engine.getTimeline().playheadMs).toBe(1_200);
    });
  });

  describe('cursor', () => {
    const cursorAt = (timeMs: number, y: number) => {
      renderer.getCanvas().dispatchEvent(eventAt('mousemove', renderer.getXFromTime(timeMs), y));
      return renderer.getCanvas().style.cursor;
    };

    it('shows what a drag would do', () => {
      first.setSelection(500, 1_000);

      expect(cursorAt(500, FIRST_LANE_Y)).toBe('ew-resize');
      expect(cursorAt(1_000, FIRST_LANE_Y)).toBe('ew-resize');
      expect(cursorAt(750, FIRST_LANE_Y)).toBe('grab');
      expect(cursorAt(1_500, FIRST_LANE_Y)).toBe('crosshair');
      expect(cursorAt(750, SECOND_LANE_Y)).toBe('crosshair');
      expect(cursorAt(-500, FIRST_LANE_Y)).toBe('default');
    });
  });

  describe('wheel', () => {
    it('zooms around the pointer', () => {
      const x = HEADER_WIDTH + 150;
      const timeMs = renderer.getTimeFromX(x);
      const event = wheel(x, { deltaY: -100 });

      expect(engine.getTimeline().zoom).toBeCloseTo(120);
      expect(renderer.getTimeFromX(x)).toBeCloseTo(timeMs);
      expect(event.defaultPrevented).toBe(true);

      wheel(x, { deltaY: 100 });
      expect(engine.getTimeline().zoom).toBeCloseTo(100);
    });

    it('stays between minZoom and maxZoom', () => {
      createRenderer({ minZoom: 90, maxZoom: 110 });

      wheel(HEADER_WIDTH, { deltaY: -100 });
      expect(engine.getTimeline().zoom).toBe(110);
      wheel(HEADER_WIDTH, { deltaY: 100 });
      wheel(HEADER_WIDTH, { deltaY: 100 });
      expect(engine.getTimeline().zoom).toBe(90);
    });

    it('never zooms in the opposite direction when the zoom is already out of limits', () => {
      createRenderer({ minZoom: 200, maxZoom: 1_000 });
      wheel(HEADER_WIDTH, { deltaY: 100 });

      expect(engine.getTimeline().zoom).toBe(100);
    });

    it('does not zoom when it only moves sideways', () => {
      wheel(HEADER_WIDTH, { deltaX: 50 });

      expect(engine.getTimeline().zoom).toBe(100);
    });

    it.each(['deltaY', 'deltaX'])('scrolls the tracks with Shift (%s)', (axis) => {
      const onVerticalScroll = vi.fn();
      createRenderer({ onVerticalScroll });
      for (let i = 0; i < 4; i++) addTrack();

      wheel(HEADER_WIDTH, { shiftKey: true, [axis]: 60 });

      expect(renderer.scrollTop).toBe(60);
      expect(engine.getTimeline().zoom).toBe(100);
      expect(onVerticalScroll).toHaveBeenCalledExactlyOnceWith(60);
    });

    it('does not report a scroll when all the tracks fit', () => {
      const onVerticalScroll = vi.fn();
      createRenderer({ onVerticalScroll });
      wheel(HEADER_WIDTH, { shiftKey: true, deltaY: 60 });

      expect(renderer.scrollTop).toBe(0);
      expect(onVerticalScroll).not.toHaveBeenCalled();
    });
  });

  it('acts on the track that is under the pointer after scrolling', () => {
    for (let i = 0; i < 4; i++) addTrack();
    renderer.scrollTop = TRACK_HEIGHT;
    drag(500, 1_500, FIRST_LANE_Y);

    expect(selectionOf(first)).toEqual([]);
    expect(selectionOf(second)).toEqual([[500, 1_500]]);
  });

  it('stops when the renderer is destroyed, even during a drag', () => {
    press(500, FIRST_LANE_Y);
    renderer.destroy();
    moveTo(1_500, FIRST_LANE_Y);
    click(1_200, FIRST_LANE_Y);

    expect(selectionOf(first)).toEqual([]);
    expect(engine.getTimeline().playheadMs).toBe(0);
  });
});
