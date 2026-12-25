import { Playhead } from './playhead';
import { TimeRuler } from './time-ruler';
import { TrackLane, type TrackLaneData } from './track-lane';
import type { RendererAdapter, RendererOptions } from './types';

export interface RendererState {
  tracks: TrackLaneData[];
  durationMs: number;
  playheadMs: number;
  scrollMs: number;
  zoom: number;
  isPlaying: boolean;
}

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

export class Canvas2DRenderer implements RendererAdapter {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private timeRuler: TimeRuler;
  private trackLane: TrackLane;
  private playhead: Playhead;
  private options: Required<RendererOptions>;
  private animationFrameId: number | null = null;
  private currentData: RendererState | null = null;

  constructor(container: HTMLElement, options?: RendererOptions) {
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

    this.resize(container.clientWidth || 800, container.clientHeight || 400);
  }

  setData(state: RendererState): void {
    this.currentData = state;
  }

  render(): void {
    if (!this.currentData) return;

    const data = this.currentData;
    const dpr = window.devicePixelRatio || 1;
    const displayWidth = this.canvas.width / dpr;
    const displayHeight = this.canvas.height / dpr;

    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    this.ctx.fillStyle = this.options.backgroundColor;
    this.ctx.fillRect(0, 0, displayWidth, displayHeight);

    const { headerWidth } = this.options;
    this.ctx.save();
    this.ctx.translate(headerWidth, 0);
    this.timeRuler.draw(
      this.ctx,
      displayWidth - headerWidth,
      data.durationMs,
      data.scrollMs,
      data.zoom,
    );
    this.ctx.restore();

    let yOffset = this.options.timeRulerHeight;
    for (const track of data.tracks) {
      const playedMs = data.playheadMs - (track.offsetMs ?? 0);
      const playedPercentage = Math.max(0, Math.min(playedMs / track.durationMs, 1));
      this.trackLane.draw(
        this.ctx,
        track,
        0,
        yOffset,
        displayWidth,
        playedPercentage,
        data.scrollMs,
        data.zoom,
      );
      yOffset += this.options.trackHeight;
    }

    if (data.durationMs > 0) {
      const playheadX = this.getXFromTime(data.playheadMs);
      if (playheadX >= headerWidth) {
        this.playhead.draw(this.ctx, playheadX, displayHeight);
      }
    }
  }

  startAnimation(getState: () => RendererState): void {
    this.stopAnimation();
    const loop = () => {
      this.setData(getState());
      this.render();
      this.animationFrameId = requestAnimationFrame(loop);
    };
    this.animationFrameId = requestAnimationFrame(loop);
  }

  stopAnimation(): void {
    if (this.animationFrameId != null) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
  }

  resize(width: number, height: number): void {
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = width * dpr;
    this.canvas.height = height * dpr;
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
  }

  getCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  destroy(): void {
    this.stopAnimation();
    if (this.canvas.parentNode) {
      this.canvas.parentNode.removeChild(this.canvas);
    }
  }

  /** `x` is measured from the left edge of the canvas, header included. */
  getTimeFromX(x: number): number {
    if (!this.currentData) return 0;
    const pixelsPerMs = this.currentData.zoom / 1000;
    return this.currentData.scrollMs + (x - this.options.headerWidth) / pixelsPerMs;
  }

  /** Measured from the left edge of the canvas, header included. */
  getXFromTime(timeMs: number): number {
    if (!this.currentData) return 0;
    const pixelsPerMs = this.currentData.zoom / 1000;
    return this.options.headerWidth + (timeMs - this.currentData.scrollMs) * pixelsPerMs;
  }
}
