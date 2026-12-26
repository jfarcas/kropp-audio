import type { AutomationPoint, KroppAudioEngine, Region, Track } from '@kropp-audio/core';
import {
  type AutomatedParameter,
  findAutomationPoint,
  getAutomation,
  getValueAtY,
  limitValue,
} from './automation-overlay';
import type { Canvas2DRenderer } from './canvas2d-renderer';
import { type ClipView, getClipTime } from './clip-view';
import { type FadeSide, findFadeHandle, getHeardFade } from './fade-overlay';
import { RegionOverlay } from './region-overlay';
import { scrollTracksTo } from './scroll-tracks';
import type { RendererOptions } from './types';

/** With a shorter movement, pressing and releasing the button is a click. */
const DRAG_THRESHOLD_PX = 3;
const WHEEL_ZOOM_FACTOR = 1.2;
const MIN_REGION_MS = 1;

const PRIMARY_BUTTON = 0;
const PRIMARY_BUTTON_PRESSED = 1;

type RegionPart = 'left' | 'right' | 'body';

/** What was under the pointer when the button went down. */
interface Press {
  x: number;
  y: number;
  timeMs: number;
  /** Ctrl or Cmd: keeps what is already selected. */
  keepsSelection: boolean;
  isDrag: boolean;
  /** Moves the fade handle or the automation point that is pressed. */
  moveHandle?: (deltaMs: number, y: number) => void;
  /** The track whose header is pressed, and where the pointer is now. */
  header?: { track: Track; pointerY: number };
  /** Missing when the drag does not edit the selection. */
  track?: Track;
  /** The pressed region as it was then, or the one that the drag is creating. */
  region?: Pick<Region, 'id' | 'startMs' | 'endMs'>;
  /** Missing when the drag creates a region. */
  part?: RegionPart;
}

/** The places of a track in the list before and after it is dropped. */
export interface TrackMove {
  fromIndex: number;
  toIndex: number;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

/** Edits and reorders the tracks, moves the playhead and changes the view with the mouse. */
export class MouseControls {
  private engine: KroppAudioEngine;
  private renderer: Canvas2DRenderer;
  private options: Required<RendererOptions>;
  private onTrackMoveChange: () => void;
  private canvas: HTMLCanvasElement;
  private regionOverlay = new RegionOverlay();
  private press: Press | null = null;
  /** The automation point that the first press of a double click has added. */
  private addedPointId: string | null = null;

  constructor(
    engine: KroppAudioEngine,
    renderer: Canvas2DRenderer,
    options: Required<RendererOptions>,
    onTrackMoveChange: () => void,
  ) {
    this.engine = engine;
    this.renderer = renderer;
    this.options = options;
    this.onTrackMoveChange = onTrackMoveChange;
    this.canvas = renderer.getCanvas();
    // Without this, a drag that leaves the canvas selects the text of the page.
    this.canvas.style.userSelect = 'none';
    this.canvas.addEventListener('mousedown', this.handleMouseDown);
    this.canvas.addEventListener('dblclick', this.handleDoubleClick);
    this.canvas.addEventListener('mousemove', this.updateCursor);
    this.canvas.addEventListener('wheel', this.handleWheel, { passive: false });
  }

  destroy(): void {
    this.endPress();
    this.canvas.removeEventListener('mousedown', this.handleMouseDown);
    this.canvas.removeEventListener('dblclick', this.handleDoubleClick);
    this.canvas.removeEventListener('mousemove', this.updateCursor);
    this.canvas.removeEventListener('wheel', this.handleWheel);
  }

  private handleMouseDown = (event: MouseEvent): void => {
    const { x, y } = this.getPosition(event);
    if (event.button !== PRIMARY_BUTTON) return;

    const isFirstClick = event.detail <= 1;
    if (isFirstClick) this.addedPointId = null;

    const track = this.renderer.getTrackFromY(y);
    const isOnHeader = x < this.options.headerWidth;
    if (isOnHeader && !track) return;

    const moveHandle = track && !isOnHeader ? this.pressHandle(track, x, y) : undefined;
    const isSelecting = !isOnHeader && !moveHandle && this.options.editMode === 'selection';
    this.press = {
      x,
      y,
      timeMs: this.renderer.getTimeFromX(x),
      keepsSelection: event.ctrlKey || event.metaKey,
      isDrag: false,
      moveHandle,
      ...(track && isOnHeader && { header: { track, pointerY: y } }),
      ...(track && isSelecting && { track, ...this.findSelectedRegion(track, x, y) }),
    };
    // The pointer can leave the canvas during a drag.
    window.addEventListener('mousemove', this.handleDrag);
    window.addEventListener('mouseup', this.handleMouseUp);
  };

  private handleDrag = (event: MouseEvent): void => {
    const { press } = this;
    if (!press) return;

    const wasReleasedOutsideWindow = !(event.buttons & PRIMARY_BUTTON_PRESSED);
    if (wasReleasedOutsideWindow) {
      this.endPress();
      return;
    }

    const { x, y } = this.getPosition(event);
    const deltaY = press.moveHandle || press.header ? y - press.y : 0;
    if (!press.isDrag && Math.hypot(x - press.x, deltaY) < DRAG_THRESHOLD_PX) return;
    press.isDrag = true;

    if (press.header) {
      press.header.pointerY = y;
      this.canvas.style.cursor = 'grabbing';
      this.onTrackMoveChange();
      return;
    }

    const timeMs = this.renderer.getTimeFromX(x);
    press.moveHandle?.(timeMs - press.timeMs, y);
    if (!press.track) return;
    if (press.region && press.part) {
      this.adjustRegion(press.track, press.region, press.part, timeMs - press.timeMs);
    } else {
      this.selectRange(press, press.track, timeMs);
    }
  };

  private handleMouseUp = (event: MouseEvent): void => {
    const { press } = this;
    if (!press || event.button !== PRIMARY_BUTTON) return;
    const { trackMove } = this;
    this.endPress();
    if (trackMove) this.moveTrack(trackMove);
    if (press.isDrag || press.moveHandle || press.header) return;

    if (press.track && press.region) {
      press.track.regions.removeRegion(press.region.id);
      return;
    }
    if (!press.keepsSelection) this.clearSelections();
    this.engine.seek(press.timeMs);
  };

  private handleDoubleClick = (event: MouseEvent): void => {
    const { x, y } = this.getPosition(event);
    const track = x < this.options.headerWidth ? undefined : this.renderer.getTrackFromY(y);
    const { editMode } = this.options;
    if (!track || editMode === 'selection' || this.findFade(track, x, y)) return;

    const point = this.findPoint(track, editMode, x, y);
    if (point && point.id !== this.addedPointId) {
      getAutomation(track, editMode).removePoint(point.id);
    }
  };

  /** Returns what moves the handle under the pointer, if there is one or the press adds one. */
  private pressHandle(track: Track, x: number, y: number): Press['moveHandle'] {
    if (!track.hasAudio()) return undefined;
    const side = this.findFade(track, x, y);
    if (side) return this.createFadeMover(track, side);

    const { editMode } = this.options;
    if (editMode === 'selection') return undefined;
    const point = this.findPoint(track, editMode, x, y) ?? this.addPoint(track, editMode, x, y);
    return point && this.createPointMover(track, editMode, point, y);
  }

  private createFadeMover(track: Track, side: FadeSide): Press['moveHandle'] {
    const limit = (ms: number) => getHeardFade(ms, track.durationMs);
    if (side === 'in') {
      const startMs = limit(track.fadeInMs);
      return (deltaMs) => track.setFadeIn(limit(startMs + deltaMs), track.fadeInCurve);
    }
    const startMs = limit(track.fadeOutMs);
    return (deltaMs) => track.setFadeOut(limit(startMs - deltaMs), track.fadeOutCurve);
  }

  /** Adds a point under the pointer. Returns undefined where there is no audio. */
  private addPoint(
    track: Track,
    parameter: AutomatedParameter,
    x: number,
    y: number,
  ): AutomationPoint | undefined {
    const view = this.getClipView(track);
    const timeMs = getClipTime(view, x - this.options.headerWidth);
    if (timeMs < 0 || timeMs > track.durationMs) return undefined;

    const value = limitValue(parameter, getValueAtY(parameter, this.getLaneY(y), view.height));
    const point = getAutomation(track, parameter).addPoint(timeMs, value);
    this.addedPointId = point.id;
    return point;
  }

  private createPointMover(
    track: Track,
    parameter: AutomatedParameter,
    { id, timeMs, value }: AutomationPoint,
    pressedY: number,
  ): Press['moveHandle'] {
    const automation = getAutomation(track, parameter);
    const valueAt = (y: number) => getValueAtY(parameter, y, this.getClipView(track).height);
    return (deltaMs, y) => {
      const points = automation.getPoints();
      const index = points.findIndex((point) => point.id === id);
      const minMs = Math.max(0, points[index - 1]?.timeMs ?? 0);
      const maxMs = Math.min(track.durationMs, points[index + 1]?.timeMs ?? track.durationMs);
      automation.updatePoint(id, {
        timeMs: clamp(timeMs + deltaMs, minMs, maxMs),
        value: limitValue(parameter, value + valueAt(y) - valueAt(pressedY)),
      });
    };
  }

  /** The track that is being dragged by its header. Null when there is none. */
  get trackMove(): TrackMove | null {
    const { press } = this;
    if (!press?.header || !press.isDrag) return null;
    const tracks = this.engine.getAllTracks();
    const fromIndex = tracks.indexOf(press.header.track);
    if (fromIndex === -1) return null;

    const { timeRulerHeight, trackHeight } = this.options;
    const listY = press.header.pointerY - timeRulerHeight + this.renderer.scrollTop;
    const nearestEdge = clamp(Math.round(listY / trackHeight), 0, tracks.length);
    return { fromIndex, toIndex: nearestEdge > fromIndex ? nearestEdge - 1 : nearestEdge };
  }

  private moveTrack({ fromIndex, toIndex }: TrackMove): void {
    const ids = this.engine.getAllTracks().map(({ id }) => id);
    ids.splice(toIndex, 0, ...ids.splice(fromIndex, 1));
    this.engine.reorderTracks(ids);
  }

  private endPress(): void {
    const { trackMove } = this;
    this.press = null;
    if (trackMove) this.onTrackMoveChange();
    window.removeEventListener('mousemove', this.handleDrag);
    window.removeEventListener('mouseup', this.handleMouseUp);
  }

  private handleWheel = (event: WheelEvent): void => {
    event.preventDefault();
    if (event.shiftKey) {
      // Some browsers turn the wheel sideways while Shift is pressed.
      const deltaY = event.deltaY || event.deltaX;
      scrollTracksTo(this.renderer, this.renderer.scrollTop + deltaY, this.options);
    } else if (event.deltaY !== 0) {
      this.zoomAround(this.getPosition(event).x, event.deltaY < 0);
    }
  };

  private zoomAround(pointerX: number, isZoomIn: boolean): void {
    const timeline = this.engine.getTimeline();
    const { headerWidth, minZoom, maxZoom } = this.options;
    const x = Math.max(pointerX, headerWidth);
    const timeMs = this.renderer.getTimeFromX(x);

    // The page can set a zoom out of the limits, for example to fit a long audio.
    timeline.zoom = isZoomIn
      ? Math.min(timeline.zoom * WHEEL_ZOOM_FACTOR, Math.max(maxZoom, timeline.zoom))
      : Math.max(timeline.zoom / WHEEL_ZOOM_FACTOR, Math.min(minZoom, timeline.zoom));
    timeline.scrollMs = timeMs - timeline.pixelsToTime(x - headerWidth);
  }

  private adjustRegion(
    track: Track,
    { id, startMs, endMs }: NonNullable<Press['region']>,
    part: RegionPart,
    deltaMs: number,
  ): void {
    if (part === 'left') {
      const start = clamp(startMs + deltaMs, 0, endMs - MIN_REGION_MS);
      track.regions.updateRegion(id, { startMs: start });
    } else if (part === 'right') {
      const end = clamp(endMs + deltaMs, startMs + MIN_REGION_MS, track.durationMs);
      track.regions.updateRegion(id, { endMs: end });
    } else {
      const delta = clamp(deltaMs, -startMs, track.durationMs - endMs);
      track.regions.updateRegion(id, { startMs: startMs + delta, endMs: endMs + delta });
    }
  }

  /** Selects from where the button went down to `timeMs`, only where there is audio. */
  private selectRange(press: Press, track: Track, timeMs: number): void {
    const offsetMs = track.getClip()?.getOffsetMs() ?? 0;
    const toClipTime = (ms: number) => clamp(ms - offsetMs, 0, track.durationMs);
    const startMs = toClipTime(Math.min(press.timeMs, timeMs));
    const endMs = toClipTime(Math.max(press.timeMs, timeMs));

    if (endMs <= startMs) {
      if (press.region) track.regions.removeRegion(press.region.id);
      press.region = undefined;
    } else if (press.region) {
      track.regions.updateRegion(press.region.id, { startMs, endMs });
    } else {
      if (!press.keepsSelection) this.clearSelections();
      press.region = track.regions.addSelection(startMs, endMs);
    }
  }

  private clearSelections(): void {
    for (const track of this.engine.getAllTracks()) track.clearSelections();
  }

  private updateCursor = (event: MouseEvent): void => {
    if (this.press) return;
    this.canvas.style.cursor = this.getCursor(this.getPosition(event));
  };

  private getCursor({ x, y }: { x: number; y: number }): string {
    const track = this.renderer.getTrackFromY(y);
    if (x < this.options.headerWidth) return track ? 'grab' : 'default';
    if (track && this.findFade(track, x, y)) return 'ew-resize';
    const { editMode } = this.options;
    if (editMode !== 'selection') {
      return track && this.findPoint(track, editMode, x, y) ? 'grab' : 'crosshair';
    }
    const part = track && this.findSelectedRegion(track, x, y)?.part;
    if (!part) return 'crosshair';
    return part === 'body' ? 'grab' : 'ew-resize';
  }

  private getClipView(track: Track): ClipView {
    const { headerWidth, trackHeight } = this.options;
    const { scrollMs, zoom } = this.engine.getTimeline();
    return {
      width: this.canvas.clientWidth - headerWidth,
      height: trackHeight - 1,
      durationMs: track.durationMs,
      scrollMs: scrollMs - (track.getClip()?.getOffsetMs() ?? 0),
      zoom,
    };
  }

  /** From the top of the track that is at that height of the canvas. */
  private getLaneY(y: number): number {
    const { timeRulerHeight, trackHeight } = this.options;
    return (y - timeRulerHeight + this.renderer.scrollTop) % trackHeight;
  }

  private findFade(track: Track, x: number, y: number): FadeSide | undefined {
    if (!track.hasAudio()) return undefined;
    const clipX = x - this.options.headerWidth;
    return findFadeHandle(track, this.getClipView(track), clipX, this.getLaneY(y));
  }

  private findPoint(
    track: Track,
    parameter: AutomatedParameter,
    x: number,
    y: number,
  ): AutomationPoint | undefined {
    const clipX = x - this.options.headerWidth;
    const automation = getAutomation(track, parameter);
    return findAutomationPoint(
      parameter,
      automation,
      this.getClipView(track),
      clipX,
      this.getLaneY(y),
    );
  }

  private findSelectedRegion(
    track: Track,
    x: number,
    y: number,
  ): Required<Pick<Press, 'region' | 'part'>> | null {
    const { headerWidth, trackHeight } = this.options;
    const { scrollMs, zoom } = this.engine.getTimeline();
    const regions = track.getSelectedRegions();
    const hit = this.regionOverlay.hitTestHandle(
      x - headerWidth,
      y,
      regions.map(({ id, startMs, endMs, type }) => ({
        id,
        startMs,
        endMs,
        type,
        isSelected: true,
      })),
      this.canvas.clientWidth - headerWidth,
      trackHeight,
      track.durationMs,
      scrollMs - (track.getClip()?.getOffsetMs() ?? 0),
      zoom,
    );
    const region = regions.find(({ id }) => id === hit?.regionId);
    if (!hit || !region) return null;
    const { id, startMs, endMs } = region;
    return { region: { id, startMs, endMs }, part: hit.handle };
  }

  /** From the top left corner of the canvas. */
  private getPosition(event: MouseEvent): { x: number; y: number } {
    const { left, top } = this.canvas.getBoundingClientRect();
    return { x: event.clientX - left, y: event.clientY - top };
  }
}
