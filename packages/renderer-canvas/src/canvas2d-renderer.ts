import type { KroppAudioEngine, KroppAudioEvents, Track } from '@kropp-audio/core';
import { Playhead } from './playhead';
import { TimeRuler } from './time-ruler';
import { TrackLane, type TrackLaneData } from './track-lane';
import type { RendererAdapter, RendererOptions } from './types';

/** Every change that is visible in the canvas emits one of these. */
const REDRAW_EVENTS: (keyof KroppAudioEvents)[] = [
  'track:added',
  'track:removed',
  'track:reordered',
  'track:changed',
  'timeline:changed',
];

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
  snapToGrid: false,
  gridSizeMs: 1000,
};

/** Draws the tracks of an engine, and draws them again when something in it changes. */
export class Canvas2DRenderer implements RendererAdapter {
  private engine: KroppAudioEngine;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private timeRuler: TimeRuler;
  private trackLane: TrackLane;
  private playhead: Playhead;
  private options: Required<RendererOptions>;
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
    const { durationMs, playheadMs, scrollMs, zoom } = this.engine.getTimeline();
    const dpr = window.devicePixelRatio || 1;
    const displayWidth = this.canvas.width / dpr;
    const displayHeight = this.canvas.height / dpr;

    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    this.ctx.fillStyle = this.options.backgroundColor;
    this.ctx.fillRect(0, 0, displayWidth, displayHeight);

    const { headerWidth } = this.options;
    this.ctx.save();
    this.ctx.translate(headerWidth, 0);
    this.timeRuler.draw(this.ctx, displayWidth - headerWidth, durationMs, scrollMs, zoom);
    this.ctx.restore();

    let yOffset = this.options.timeRulerHeight;
    for (const track of this.engine.getAllTracks()) {
      const lane = this.getLaneData(track);
      const playedMs = playheadMs - (lane.offsetMs ?? 0);
      const playedPercentage = Math.max(0, Math.min(playedMs / lane.durationMs, 1));
      this.trackLane.draw(
        this.ctx,
        lane,
        0,
        yOffset,
        displayWidth,
        playedPercentage,
        scrollMs,
        zoom,
      );
      yOffset += this.options.trackHeight;
    }

    if (durationMs > 0) {
      const playheadX = this.getXFromTime(playheadMs);
      if (playheadX >= headerWidth) {
        this.playhead.draw(this.ctx, playheadX, displayHeight);
      }
    }
  }

  private getLaneData(track: Track): TrackLaneData {
    const clip = track.getClip();
    const selectedIds = track.regions.getSelectedRegionIds();
    return {
      trackId: track.id,
      trackName: track.name,
      peaks: clip ? this.engine.getPeakProvider().getClipPeaks(clip).peaks : undefined,
      durationMs: track.durationMs,
      offsetMs: clip?.getOffsetMs(),
      regions: track.regions.getAllRegions().map(({ id, startMs, endMs, type }) => ({
        id,
        startMs,
        endMs,
        type,
        isSelected: selectedIds.has(id),
      })),
      volume: track.volume,
      muted: track.muted,
      solo: track.solo,
      color: track.color,
    };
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
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    if (this.animationFrameId !== null) cancelAnimationFrame(this.animationFrameId);
    if (this.canvas.parentNode) {
      this.canvas.parentNode.removeChild(this.canvas);
    }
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
