import { Clip, KroppAudioEngine, type Track } from '@kropp-audio/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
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
const FADE_HANDLE_Y = RULER_HEIGHT + 6;

const AUTOMATION_MARGIN = 18;
const AUTOMATION_HEIGHT = TRACK_HEIGHT - 1 - 2 * AUTOMATION_MARGIN;
/** In the first lane. */
const yOfVolume = (volume: number) =>
  RULER_HEIGHT + AUTOMATION_MARGIN + ((2 - volume) / 2) * AUTOMATION_HEIGHT;
const yOfPan = (pan: number) => yOfVolume(1 - pan);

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
    });

    it('shows that a track can be dragged by its header', () => {
      expect(cursorAt(-500, FIRST_LANE_Y)).toBe('grab');
      expect(cursorAt(-500, RULER_Y)).toBe('default');
      expect(cursorAt(-500, BELOW_LANES_Y)).toBe('default');
    });

    it('shows what can be dragged in the fades and the automation', () => {
      first.setSelection(500, 1_000);
      first.setFadeIn(750);
      first.addVolumePoint(1_500, 1);
      expect(cursorAt(750, FADE_HANDLE_Y)).toBe('ew-resize');
      expect(cursorAt(1_500, yOfVolume(1))).toBe('crosshair');

      renderer.editMode = 'volume';
      expect(cursorAt(750, FADE_HANDLE_Y)).toBe('ew-resize');
      expect(cursorAt(1_500, yOfVolume(1))).toBe('grab');
      expect(cursorAt(750, FIRST_LANE_Y)).toBe('crosshair');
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

  describe('dragging a fade handle', () => {
    const fadesOf = (track: Track) => [track.fadeInMs, track.fadeOutMs];

    it('creates a fade from each edge of the clip', () => {
      drag(0, 500, FADE_HANDLE_Y);
      drag(2_000, 1_700, FADE_HANDLE_Y);

      expect(fadesOf(first)).toEqual([500, 300]);
      expect(fadesOf(second)).toEqual([0, 0]);
    });

    it('changes the duration and keeps the curve', () => {
      first.setFadeIn(500, 's-curve');
      first.setFadeOut(500, 'exponential');
      drag(500, 800, FADE_HANDLE_Y);
      drag(1_500, 1_600, FADE_HANDLE_Y);

      expect(fadesOf(first)).toEqual([800, 400]);
      expect([first.fadeInCurve, first.fadeOutCurve]).toEqual(['s-curve', 'exponential']);
    });

    it('keeps the fades between zero and the length of the clip', () => {
      drag(0, 5_000, FADE_HANDLE_Y);
      expect(first.fadeInMs).toBe(2_000);
      drag(2_000, -500, FADE_HANDLE_Y);
      expect(first.fadeInMs).toBe(0);

      drag(2_000, -500, FADE_HANDLE_Y);
      expect(first.fadeOutMs).toBe(2_000);
      first.setFadeIn(1_000);
      drag(0, 5_000, FADE_HANDLE_Y);
      expect(first.fadeOutMs).toBe(0);
    });

    it('starts from what is heard of a fade that is longer than the clip', () => {
      first.setFadeIn(8_000);
      drag(2_000, 1_500, FADE_HANDLE_Y);

      expect(first.fadeInMs).toBe(1_500);
    });

    it('works with an offset, scroll and zoom', () => {
      first.setFadeIn(500);
      first.setOffset(1_000);
      Object.assign(engine.getTimeline(), { zoom: 200, scrollMs: 800 });
      drag(1_500, 1_700, FADE_HANDLE_Y);

      expect(first.fadeInMs).toBeCloseTo(700);
    });

    it('has priority over a region, only on the handle', () => {
      first.setFadeIn(500);
      first.setSelection(500, 1_000);
      drag(500, 600, FADE_HANDLE_Y);
      expect(selectionOf(first)).toEqual([[500, 1_000]]);
      expect(first.fadeInMs).toBe(600);

      drag(500, 400, FIRST_LANE_Y);
      expect(selectionOf(first)).toEqual([[400, 1_000]]);
      expect(first.fadeInMs).toBe(600);
    });

    it.each(['selection', 'volume', 'pan'] as const)('works while the mouse edits: %s', (mode) => {
      renderer.editMode = mode;
      drag(0, 500, FADE_HANDLE_Y);

      expect(first.fadeInMs).toBe(500);
      expect(first.volumeAutomationPoints.getPoints()).toEqual([]);
      expect(first.panAutomationPoints.getPoints()).toEqual([]);
    });

    it('is undone in one step', () => {
      first.setFadeIn(500);
      first.setFadeOut(100);
      drag(500, 800, FADE_HANDLE_Y);
      engine.undo();

      expect(fadesOf(first)).toEqual([500, 100]);
    });

    it('does nothing with a click', () => {
      first.setFadeIn(500);
      first.setSelection(500, 1_000);
      click(500, FADE_HANDLE_Y);

      expect(first.fadeInMs).toBe(500);
      expect(selectionOf(first)).toEqual([[500, 1_000]]);
      expect(engine.getTimeline().playheadMs).toBe(0);
    });

    it('ends when the button was released outside the window', () => {
      press(0, FADE_HANDLE_Y);
      moveTo(500, FADE_HANDLE_Y);
      moveTo(800, FADE_HANDLE_Y, { buttons: 0 });
      moveTo(900, FADE_HANDLE_Y);

      expect(first.fadeInMs).toBe(500);
    });
  });

  describe.each([
    ['volume', yOfVolume, 2],
    ['pan', yOfPan, -1],
  ] as const)('editing the %s automation', (parameter, yOf, topValue) => {
    const bottomValue = parameter === 'volume' ? 0 : 1;
    const automationOf = (track: Track) => track[`${parameter}AutomationPoints`];
    const pointsOf = (track: Track) =>
      automationOf(track)
        .getPoints()
        .map(({ timeMs, value }) => [timeMs, value]);
    /** Mouse events have whole pixels, and each one is almost 0.05 of the value. */
    const near = (timeMs: number, value: number) => [
      expect.closeTo(timeMs, 5),
      expect.closeTo(value, 1),
    ];

    /** With the real mouse, so the browser counts the clicks. */
    const doubleClick = (timeMs: number, y: number) =>
      userEvent.dblClick(renderer.getCanvas(), {
        position: { x: renderer.getXFromTime(timeMs), y },
      });

    beforeEach(() => {
      renderer.editMode = parameter;
    });

    it('adds a point where the track is pressed', () => {
      click(500, yOf(0.5));
      click(1_200, yOf(0.2) + TRACK_HEIGHT);

      expect(pointsOf(first)).toEqual([near(500, 0.5)]);
      expect(pointsOf(second)).toEqual([near(1_200, 0.2)]);
      expect(engine.getTimeline().playheadMs).toBe(0);
    });

    it('limits the value of a point that is added in the margins', () => {
      click(500, yOf(topValue) - 10);
      click(1_500, yOf(bottomValue) + 10);

      expect(pointsOf(first)).toEqual([near(500, topValue), near(1_500, bottomValue)]);
    });

    it('drags the point that has just been added, in one step', () => {
      automationOf(first).addPoint(1_800, 0);
      press(500, yOf(0.5));
      moveTo(600, yOf(0.4));
      moveTo(700, yOf(0.2));
      release(700, yOf(0.2));
      expect(pointsOf(first)).toEqual([near(700, 0.2), near(1_800, 0)]);

      engine.undo();
      expect(pointsOf(first)).toEqual([near(1_800, 0)]);
    });

    it('moves a point as far as the pointer, also only up or down', () => {
      automationOf(first).addPoint(1_000, 0.5);
      press(1_040, yOf(0.5) + 3);
      moveTo(1_040, yOf(0.2) + 3);
      release(1_040, yOf(0.2) + 3);
      expect(pointsOf(first)).toEqual([near(1_000, 0.2)]);

      drag(1_000, 1_300, yOf(0.2));
      expect(pointsOf(first)).toEqual([near(1_300, 0.2)]);
    });

    it('does not move a point with a click', () => {
      automationOf(first).addPoint(1_000, 0.5);
      press(1_000, yOf(0.5));
      moveTo(1_010, yOf(0.5) + 1);
      release(1_010, yOf(0.5) + 1);

      expect(pointsOf(first)).toEqual([[1_000, 0.5]]);
    });

    it('keeps a point between its neighbours, the edges of the clip and the limits', () => {
      automationOf(first).addPoints([
        { timeMs: 500, value: 0.5 },
        { timeMs: 1_000, value: 0.5 },
        { timeMs: 1_500, value: 0.5 },
      ]);
      const dragPoint = (fromMs: number, toMs: number, y: number) => {
        press(fromMs, yOf(0.5));
        moveTo(toMs, y);
        release(toMs, y);
      };

      dragPoint(1_000, 1_800, 300);
      expect(pointsOf(first)[1]).toEqual(near(1_500, bottomValue));
      engine.undo();
      dragPoint(1_000, 200, 0);
      expect(pointsOf(first)[1]).toEqual(near(500, topValue));
      engine.undo();
      dragPoint(500, -500, yOf(0.5));
      dragPoint(1_500, 4_000, yOf(0.5));
      expect(pointsOf(first)).toEqual([near(0, 0.5), near(1_000, 0.5), near(2_000, 0.5)]);
    });

    it('works in clip time with an offset, scroll and zoom', () => {
      first.setOffset(1_000);
      Object.assign(engine.getTimeline(), { zoom: 200, scrollMs: 800 });
      drag(1_500, 1_700, yOf(0.5));

      expect(pointsOf(first)).toEqual([near(700, 0.5)]);
    });

    it('works after scrolling the tracks', () => {
      for (let i = 0; i < 4; i++) addTrack();
      renderer.scrollTop = TRACK_HEIGHT + 10;
      click(500, yOf(0.5) - 10);

      expect(pointsOf(first)).toEqual([]);
      expect(pointsOf(second)).toEqual([near(500, 0.5)]);
    });

    it('does not change the selection', () => {
      first.setSelection(500, 1_000);
      click(750, yOf(0.5));
      drag(1_200, 1_600, yOf(0.5));

      expect(selectionOf(first)).toEqual([[500, 1_000]]);
    });

    it('moves the playhead with a click where there is no audio, and selects nothing', () => {
      click(3_000, FIRST_LANE_Y);
      expect(engine.getTimeline().playheadMs).toBe(2_000);
      click(500, RULER_Y);
      expect(engine.getTimeline().playheadMs).toBe(500);

      drag(3_000, 1_000, FIRST_LANE_Y);
      expect(selectionOf(first)).toEqual([]);
      expect(pointsOf(first)).toEqual([]);
    });

    it('removes a point with a double click, in one step', async () => {
      automationOf(first).addPoints([
        { timeMs: 500, value: 0.5 },
        { timeMs: 1_000, value: 0.2 },
      ]);
      await doubleClick(500, yOf(0.5));
      expect(pointsOf(first)).toEqual([[1_000, 0.2]]);

      engine.undo();
      expect(pointsOf(first)).toHaveLength(2);
    });

    it('adds only one point with a double click in an empty place', async () => {
      await doubleClick(500, yOf(0.5));
      expect(pointsOf(first)).toHaveLength(1);

      engine.undo();
      expect(pointsOf(first)).toEqual([]);
      expect(engine.getTimeline().playheadMs).toBe(0);
    });

    it('ends when the button was released outside the window', () => {
      press(500, yOf(0.5));
      moveTo(700, yOf(0.5));
      moveTo(900, yOf(0.5), { buttons: 0 });
      moveTo(1_000, yOf(0.5));

      expect(pointsOf(first)).toEqual([near(700, 0.5)]);
    });
  });

  describe('dragging a track by its header', () => {
    const HEADER_MS = -500;
    const TRACK_COLOR = [0, 0, 160];
    const LINE_COLOR = [255, 180, 0];
    let third: Track;

    beforeEach(() => {
      third = addTrack();
    });

    /** The edge above the lane that is in that position. */
    const topOfLane = (index: number) => RULER_HEIGHT + index * TRACK_HEIGHT;
    const middleOfLane = (index: number) => topOfLane(index) + TRACK_HEIGHT / 2;

    function dragHeader(fromY: number, toY: number): void {
      press(HEADER_MS, fromY);
      moveTo(HEADER_MS, (fromY + toY) / 2);
      moveTo(HEADER_MS, toY);
      release(HEADER_MS, toY);
    }

    it.each([
      ['down one place', 0, 2, [1, 0, 2]],
      ['to the end', 0, 3, [1, 2, 0]],
      ['up one place', 2, 1, [0, 2, 1]],
      ['to the start', 2, 0, [2, 0, 1]],
    ])('moves it %s', (_name, from, edge, expected) => {
      const tracks = [first, second, third];
      dragHeader(middleOfLane(from), topOfLane(edge) + 5);
      expect(engine.getAllTracks()).toEqual(expected.map((index) => tracks[index]));
    });

    it('is undone in one step', () => {
      dragHeader(middleOfLane(0), topOfLane(3));

      engine.undo();
      expect(engine.getAllTracks()).toEqual([first, second, third]);
      engine.redo();
      expect(engine.getAllTracks()).toEqual([second, third, first]);
    });

    it('moves it to the ends from outside the lanes', () => {
      dragHeader(middleOfLane(1), 5);
      expect(engine.getAllTracks()).toEqual([second, first, third]);

      dragHeader(middleOfLane(0), 1_000);
      expect(engine.getAllTracks()).toEqual([first, third, second]);
    });

    it('records nothing when it is dropped in its place', () => {
      const reordered = vi.fn();
      engine.on('track:reordered', reordered);

      click(HEADER_MS, middleOfLane(1));
      dragHeader(middleOfLane(1), topOfLane(1) + 5);
      dragHeader(middleOfLane(1), topOfLane(2) + 5);

      expect(reordered).not.toHaveBeenCalled();
    });

    it('leaves the selection and the playhead', () => {
      first.setSelection(500, 1_000);
      engine.seek(300);

      click(HEADER_MS, middleOfLane(0));
      dragHeader(middleOfLane(0), topOfLane(2));

      expect(selectionOf(first)).toEqual([[500, 1_000]]);
      expect(engine.getTimeline().playheadMs).toBe(300);
    });

    it('works after scrolling the tracks', () => {
      for (let i = 0; i < 3; i++) addTrack();
      renderer.scrollTop = TRACK_HEIGHT;
      dragHeader(middleOfLane(0), topOfLane(2));

      expect(engine.getAllTracks().slice(0, 3)).toEqual([first, third, second]);
    });

    it('keeps working when the tracks change during the drag', () => {
      press(HEADER_MS, middleOfLane(0));
      moveTo(HEADER_MS, topOfLane(3));
      engine.removeTrack(second.id);
      release(HEADER_MS, topOfLane(3));
      expect(engine.getAllTracks()).toEqual([third, first]);

      press(HEADER_MS, middleOfLane(0));
      moveTo(HEADER_MS, topOfLane(2));
      engine.removeTrack(third.id);
      release(HEADER_MS, topOfLane(2));
      expect(engine.getAllTracks()).toEqual([first]);
    });

    it('is cancelled when the button was released outside the window', () => {
      press(HEADER_MS, middleOfLane(0));
      moveTo(HEADER_MS, topOfLane(3));
      moveTo(HEADER_MS, topOfLane(3), { buttons: 0 });
      release(HEADER_MS, topOfLane(3));

      expect(engine.getAllTracks()).toEqual([first, second, third]);
    });

    it('shows where it will land, until it is dropped', async () => {
      createRenderer({ backgroundColor: `rgb(${TRACK_COLOR.join()})` });
      const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
      const pixelAt = (x: number, y: number) => {
        const context = renderer.getCanvas().getContext('2d');
        const scale = window.devicePixelRatio;
        return Array.from(context?.getImageData(x * scale, y * scale, 1, 1).data.slice(0, 3) ?? []);
      };
      /** The edges between lanes that have the line, over the headers and over the waveforms. */
      const markedEdges = () =>
        [0, 1, 2, 3].filter((index) =>
          [50, 550].every((x) => {
            const pixel = pixelAt(x, topOfLane(index) + (index === 0 ? 1 : 0));
            return pixel.join() === LINE_COLOR.join();
          }),
        );

      press(HEADER_MS, middleOfLane(0));
      await nextFrame();
      expect(markedEdges()).toEqual([]);

      const marked: number[][] = [];
      for (const y of [topOfLane(1), topOfLane(2), 1_000]) {
        moveTo(HEADER_MS, y);
        await nextFrame();
        marked.push(markedEdges());
      }
      expect(marked).toEqual([[], [2], [3]]);
      expect(pixelAt(550, middleOfLane(0) + 20)).not.toEqual(TRACK_COLOR);
      expect(pixelAt(550, middleOfLane(1) + 20)).toEqual(TRACK_COLOR);

      release(HEADER_MS, 1_000);
      await nextFrame();
      expect(markedEdges()).toEqual([]);

      press(HEADER_MS, middleOfLane(2));
      moveTo(HEADER_MS, 0);
      await nextFrame();
      expect(markedEdges()).toEqual([0]);
      release(HEADER_MS, 0);
    });
  });

  it('selects again after editing the automation', () => {
    renderer.editMode = 'volume';
    renderer.editMode = 'selection';
    drag(500, 1_500, FIRST_LANE_Y);

    expect(selectionOf(first)).toEqual([[500, 1_500]]);
    expect(first.volumeAutomationPoints.getPoints()).toEqual([]);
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
