import type { KroppAudioEngine, Region, Track } from '@kropp-audio/core';
import type { Canvas2DRenderer } from './canvas2d-renderer';
import { RegionOverlay } from './region-overlay';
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
  timeMs: number;
  /** Ctrl or Cmd: keeps what is already selected. */
  keepsSelection: boolean;
  isDrag: boolean;
  track?: Track;
  /** The pressed region as it was then, or the one that the drag is creating. */
  region?: Pick<Region, 'id' | 'startMs' | 'endMs'>;
  /** Missing when the drag creates a region. */
  part?: RegionPart;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

/** Edits the selection, moves the playhead and changes the view with the mouse. */
export class MouseControls {
  private engine: KroppAudioEngine;
  private renderer: Canvas2DRenderer;
  private options: Required<RendererOptions>;
  private canvas: HTMLCanvasElement;
  private regionOverlay = new RegionOverlay();
  private press: Press | null = null;

  constructor(
    engine: KroppAudioEngine,
    renderer: Canvas2DRenderer,
    options: Required<RendererOptions>,
  ) {
    this.engine = engine;
    this.renderer = renderer;
    this.options = options;
    this.canvas = renderer.getCanvas();
    // Without this, a drag that leaves the canvas selects the text of the page.
    this.canvas.style.userSelect = 'none';
    this.canvas.addEventListener('mousedown', this.handleMouseDown);
    this.canvas.addEventListener('mousemove', this.updateCursor);
    this.canvas.addEventListener('wheel', this.handleWheel, { passive: false });
  }

  destroy(): void {
    this.endPress();
    this.canvas.removeEventListener('mousedown', this.handleMouseDown);
    this.canvas.removeEventListener('mousemove', this.updateCursor);
    this.canvas.removeEventListener('wheel', this.handleWheel);
  }

  private handleMouseDown = (event: MouseEvent): void => {
    const { x, y } = this.getPosition(event);
    if (event.button !== PRIMARY_BUTTON || x < this.options.headerWidth) return;

    const track = this.renderer.getTrackFromY(y);
    this.press = {
      x,
      timeMs: this.renderer.getTimeFromX(x),
      keepsSelection: event.ctrlKey || event.metaKey,
      isDrag: false,
      track,
      ...(track && this.findSelectedRegion(track, x, y)),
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

    const { x } = this.getPosition(event);
    if (!press.isDrag && Math.abs(x - press.x) < DRAG_THRESHOLD_PX) return;
    press.isDrag = true;

    if (!press.track) return;
    const timeMs = this.renderer.getTimeFromX(x);
    if (press.region && press.part) {
      this.adjustRegion(press.track, press.region, press.part, timeMs - press.timeMs);
    } else {
      this.selectRange(press, press.track, timeMs);
    }
  };

  private handleMouseUp = (event: MouseEvent): void => {
    const { press } = this;
    if (!press || event.button !== PRIMARY_BUTTON) return;
    this.endPress();
    if (press.isDrag) return;

    if (press.track && press.region) {
      press.track.regions.removeRegion(press.region.id);
      return;
    }
    if (!press.keepsSelection) this.clearSelections();
    this.engine.seek(press.timeMs);
  };

  private endPress(): void {
    this.press = null;
    window.removeEventListener('mousemove', this.handleDrag);
    window.removeEventListener('mouseup', this.handleMouseUp);
  }

  private handleWheel = (event: WheelEvent): void => {
    event.preventDefault();
    if (event.shiftKey) {
      // Some browsers turn the wheel sideways while Shift is pressed.
      this.scrollTracks(event.deltaY || event.deltaX);
    } else if (event.deltaY !== 0) {
      this.zoomAround(this.getPosition(event).x, event.deltaY < 0);
    }
  };

  private scrollTracks(deltaY: number): void {
    const before = this.renderer.scrollTop;
    this.renderer.scrollTop += deltaY;
    const { scrollTop } = this.renderer;
    if (scrollTop !== before) this.options.onVerticalScroll(scrollTop);
  }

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
    if (x < this.options.headerWidth) return 'default';
    const track = this.renderer.getTrackFromY(y);
    const part = track && this.findSelectedRegion(track, x, y)?.part;
    if (!part) return 'crosshair';
    return part === 'body' ? 'grab' : 'ew-resize';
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
