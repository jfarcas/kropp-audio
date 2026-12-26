import type { KroppAudioEngine, KroppAudioEvents, Track } from '@kropp-audio/core';
import { type AutomationDrawInfo, getAutomation } from './automation-overlay';
import { KeyboardControls } from './keyboard-controls';
import { MouseControls } from './mouse-controls';
import { Playhead } from './playhead';
import { ScreenReader } from './screen-reader';
import { TimeRuler } from './time-ruler';
import { TrackLane, type TrackLaneData } from './track-lane';
import type { EditMode, RendererAdapter, RendererOptions } from './types';

/** Every change that is visible in the canvas emits one of these. */
const REDRAW_EVENTS: (keyof KroppAudioEvents)[] = [
  'track:added',
  'track:removed',
  'track:reordered',
  'track:changed',
  'timeline:changed',
];

const MOVED_TRACK_SHADE_COLOR = 'rgba(0, 0, 0, 0.5)';
const DROP_LINE_COLOR = '#ffb400';
const DROP_LINE_WIDTH = 4;

const DEFAULT_RENDERER_OPTIONS: Required<RendererOptions> = {
  waveColor: '#4a90d9',
  selectionColor: 'rgba(255, 180, 0, 0.3)',
  playheadColor: '#ff0000',
  backgroundColor: '#1a1a2e',
  trackHeight: 120,
  timeRulerHeight: 30,
  headerWidth: 150,
  minZoom: 1,
  maxZoom: 1000,
  editMode: 'selection',
  snapToGrid: false,
  gridSizeMs: 1000,
  onVerticalScroll: () => {},
};

/**
 * Draws the tracks of an engine, draws them again when something in it changes, and lets the user
 * edit them with the mouse and the keyboard.
 */
export class Canvas2DRenderer implements RendererAdapter {
  private engine: KroppAudioEngine;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private timeRuler: TimeRuler;
  private trackLane: TrackLane;
  private playhead: Playhead;
  private mouseControls: MouseControls;
  private keyboardControls: KeyboardControls;
  private screenReader: ScreenReader;
  private options: Required<RendererOptions>;
  private requestedScrollTop = 0;
  private animationFrameId: number | null = null;
  private unsubscribers: (() => void)[];

  constructor(engine: KroppAudioEngine, container: HTMLElement, options?: RendererOptions) {
    this.engine = engine;
    this.options = { ...DEFAULT_RENDERER_OPTIONS, ...options };

    this.canvas = document.createElement('canvas');
    this.canvas.style.display = 'block';
    container.appendChild(this.canvas);

    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Failed to get 2D context from canvas');
    this.ctx = ctx;

    this.timeRuler = new TimeRuler({ height: this.options.timeRulerHeight });
    this.trackLane = new TrackLane({
      trackHeight: this.options.trackHeight,
      headerWidth: this.options.headerWidth,
      waveColor: this.options.waveColor,
      backgroundColor: this.options.backgroundColor,
      selectionColor: this.options.selectionColor,
    });
    this.playhead = new Playhead({ color: this.options.playheadColor });

    this.mouseControls = new MouseControls(engine, this, this.options, () => this.requestRender());
    this.screenReader = new ScreenReader(engine, this.canvas, container);
    this.keyboardControls = new KeyboardControls(
      engine,
      this,
      this.screenReader,
      this.options,
      () => this.requestRender(),
    );
    this.unsubscribers = REDRAW_EVENTS.map((event) => engine.on(event, () => this.requestRender()));
    this.resize(container.clientWidth || 800, container.clientHeight || 400);
  }

  /** Draws in the next frame, once for all the changes made until then. */
  private requestRender(): void {
    this.animationFrameId ??= requestAnimationFrame(() => {
      this.animationFrameId = null;
      this.render();
    });
  }

  /** Draws now. Changes in the engine are drawn by themselves in the next frame. */
  render(): void {
    this.screenReader.updateDescription();
    const { durationMs, playheadMs, scrollMs, zoom } = this.engine.getTimeline();
    const dpr = window.devicePixelRatio || 1;
    const displayWidth = this.canvas.width / dpr;
    const displayHeight = this.getDisplayHeight();

    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    this.ctx.fillStyle = this.options.backgroundColor;
    this.ctx.fillRect(0, 0, displayWidth, displayHeight);

    const { headerWidth } = this.options;
    this.ctx.save();
    this.ctx.translate(headerWidth, 0);
    this.timeRuler.draw(this.ctx, displayWidth - headerWidth, durationMs, scrollMs, zoom);
    this.ctx.restore();

    const { timeRulerHeight, trackHeight } = this.options;
    this.ctx.save();
    this.ctx.beginPath();
    this.ctx.rect(0, timeRulerHeight, displayWidth, displayHeight - timeRulerHeight);
    this.ctx.clip();

    let yOffset = timeRulerHeight - this.scrollTop;
    for (const track of this.engine.getAllTracks()) {
      const y = yOffset;
      yOffset += trackHeight;
      if (y + trackHeight <= timeRulerHeight || y >= displayHeight) continue;

      const lane = this.getLaneData(track);
      const playedMs = playheadMs - (lane.offsetMs ?? 0);
      const playedPercentage = Math.max(0, Math.min(playedMs / lane.durationMs, 1));
      this.trackLane.draw(this.ctx, lane, 0, y, displayWidth, playedPercentage, scrollMs, zoom);
    }
    this.drawTrackMove(displayWidth, displayHeight);
    this.ctx.restore();

    if (durationMs > 0) {
      const playheadX = this.getXFromTime(playheadMs);
      if (playheadX >= headerWidth) {
        this.playhead.draw(this.ctx, playheadX, displayHeight);
      }
    }
  }

  /** Shades the track that is being dragged, and draws a line on the edge where it will land. */
  private drawTrackMove(displayWidth: number, displayHeight: number): void {
    const { trackMove } = this.mouseControls;
    if (!trackMove) return;

    const { timeRulerHeight, trackHeight } = this.options;
    const { fromIndex, toIndex } = trackMove;
    const topOf = (index: number) => timeRulerHeight - this.scrollTop + index * trackHeight;
    this.ctx.fillStyle = MOVED_TRACK_SHADE_COLOR;
    this.ctx.fillRect(0, topOf(fromIndex), displayWidth, trackHeight);
    if (toIndex === fromIndex) return;

    const edgeY = topOf(toIndex > fromIndex ? toIndex + 1 : toIndex);
    const maxY = displayHeight - DROP_LINE_WIDTH;
    const lineY = Math.max(timeRulerHeight, Math.min(edgeY - DROP_LINE_WIDTH / 2, maxY));
    this.ctx.fillStyle = DROP_LINE_COLOR;
    this.ctx.fillRect(0, lineY, displayWidth, DROP_LINE_WIDTH);
  }

  private getLaneData(track: Track): TrackLaneData {
    const clip = track.getClip();
    const selectedIds = track.regions.getSelectedRegionIds();
    const { fadeInMs, fadeInCurve, fadeOutMs, fadeOutCurve } = track;
    return {
      trackId: track.id,
      trackName: track.name,
      peaks: clip ? this.engine.getPeakProvider().getClipPeaks(clip).peaks : undefined,
      durationMs: track.durationMs,
      offsetMs: clip?.getOffsetMs(),
      regions: track.regions.getAllRegions().map(({ id, startMs, endMs, type, label }) => ({
        id,
        startMs,
        endMs,
        type,
        label,
        isSelected: selectedIds.has(id),
        isFocused: id === this.keyboardControls.focusedRegionId,
      })),
      fades: { fadeInMs, fadeInCurve, fadeOutMs, fadeOutCurve },
      automations: this.getVisibleAutomations(track),
      volume: track.volume,
      muted: track.muted,
      solo: track.solo,
      color: track.color,
    };
  }

  /** The one that the mouse edits, or all the ones with points while it edits the selection. */
  private getVisibleAutomations(track: Track): AutomationDrawInfo[] {
    const { editMode } = this.options;
    if (editMode !== 'selection') {
      const automation = getAutomation(track, editMode);
      return [{ parameter: editMode, automation, isEditable: true }];
    }
    return (['volume', 'pan'] as const)
      .map((parameter) => ({
        parameter,
        automation: getAutomation(track, parameter),
        isEditable: false,
      }))
      .filter(({ automation }) => automation.getPoints().length > 0);
  }

  private getDisplayHeight(): number {
    return this.canvas.height / (window.devicePixelRatio || 1);
  }

  /** What the mouse edits on the tracks. The handles of the fades are always available. */
  get editMode(): EditMode {
    return this.options.editMode;
  }

  set editMode(value: EditMode) {
    this.options.editMode = value;
    this.requestRender();
  }

  /** Pixels of the tracks that are hidden above, from 0 until the last track is in view. */
  get scrollTop(): number {
    const { timeRulerHeight, trackHeight } = this.options;
    const tracksHeight = this.engine.getAllTracks().length * trackHeight;
    const maxScrollTop = tracksHeight - (this.getDisplayHeight() - timeRulerHeight);
    return Math.max(0, Math.min(this.requestedScrollTop, maxScrollTop));
  }

  set scrollTop(value: number) {
    const before = this.scrollTop;
    this.requestedScrollTop = value;
    this.requestedScrollTop = this.scrollTop;
    if (this.requestedScrollTop !== before) this.requestRender();
  }

  resize(width: number, height: number): void {
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = width * dpr;
    this.canvas.height = height * dpr;
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.requestRender();
  }

  getCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  destroy(): void {
    this.mouseControls.destroy();
    this.keyboardControls.destroy();
    this.screenReader.destroy();
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    if (this.animationFrameId !== null) cancelAnimationFrame(this.animationFrameId);
    if (this.canvas.parentNode) {
      this.canvas.parentNode.removeChild(this.canvas);
    }
  }

  /** `y` is measured from the top edge of the canvas, ruler included. */
  getTrackFromY(y: number): Track | undefined {
    const { timeRulerHeight, trackHeight } = this.options;
    if (y < timeRulerHeight) return undefined;
    const index = Math.floor((y - timeRulerHeight + this.scrollTop) / trackHeight);
    return this.engine.getAllTracks()[index];
  }

  /** `x` is measured from the left edge of the canvas, header included. */
  getTimeFromX(x: number): number {
    const timeline = this.engine.getTimeline();
    return timeline.scrollMs + timeline.pixelsToTime(x - this.options.headerWidth);
  }

  /** Measured from the left edge of the canvas, header included. */
  getXFromTime(timeMs: number): number {
    const timeline = this.engine.getTimeline();
    return this.options.headerWidth + timeline.timeToPixels(timeMs - timeline.scrollMs);
  }
}
