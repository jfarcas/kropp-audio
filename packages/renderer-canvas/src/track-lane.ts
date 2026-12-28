import type { Fades, RangeFade } from '@kropp-audio/core';
import { type AutomationDrawInfo, drawAutomation } from './automation-overlay';
import type { ClipView } from './clip-view';
import { drawFadeHandles, drawFades, drawRangeFades } from './fade-overlay';
import { type RegionDrawInfo, RegionOverlay } from './region-overlay';
import { WaveformDrawer } from './waveform-drawer';

export interface TrackLaneData {
  trackId: string;
  trackName: string;
  peaks?: Float32Array[];
  durationMs: number;
  /** Start of the clip on the timeline. Default: 0. */
  offsetMs?: number;
  /** In clip time: 0 is the start of the clip. */
  regions: RegionDrawInfo[];
  fades?: Fades;
  rangeFades?: RangeFade[];
  automations?: AutomationDrawInfo[];
  volume: number;
  muted: boolean;
  solo: boolean;
  /** Waveform colour. Default: `waveColor` of the lane. */
  color?: string;
}

export interface TrackLaneOptions {
  trackHeight: number;
  headerWidth: number;
  headerBackgroundColor: string;
  separatorColor: string;
  selectedColor: string;
  fontSize: number;
  waveColor: string;
  backgroundColor: string;
  selectionColor: string;
}

const DEFAULT_OPTIONS: TrackLaneOptions = {
  trackHeight: 120,
  headerWidth: 150,
  headerBackgroundColor: '#1e1e32',
  separatorColor: '#333355',
  selectedColor: '#4a90d9',
  fontSize: 12,
  waveColor: '#4a90d9',
  backgroundColor: '#1a1a2e',
  selectionColor: 'rgba(255, 180, 0, 0.3)',
};

export class TrackLane {
  private waveformDrawer: WaveformDrawer;
  private regionOverlay: RegionOverlay;
  private options: TrackLaneOptions;

  constructor(options?: Partial<TrackLaneOptions>) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.waveformDrawer = new WaveformDrawer({ backgroundColor: this.options.backgroundColor });
    const style = { fillColor: this.options.selectionColor };
    this.regionOverlay = new RegionOverlay({ style, multiSelectStyle: style });
  }

  /** Without `zoom`, the clip fills the width of the lane. */
  draw(
    ctx: CanvasRenderingContext2D,
    data: TrackLaneData,
    x: number,
    y: number,
    width: number,
    playedPercentage?: number,
    scrollMs = 0,
    zoom?: number,
  ): void {
    ctx.fillStyle = this.options.separatorColor;
    ctx.fillRect(x, y + this.options.trackHeight - 1, width, 1);

    const headerWidth = this.options.headerWidth;
    if (headerWidth > 0) {
      this.drawHeader(ctx, data, x, y, headerWidth, this.options.trackHeight);
    }

    const waveformX = x + headerWidth;
    const waveformWidth = width - headerWidth;
    const waveformHeight = this.options.trackHeight - 1;

    if (waveformWidth <= 0 || data.durationMs <= 0) return;

    const pixelsPerSecond = zoom ?? (waveformWidth * 1000) / data.durationMs;
    const clipScrollMs = scrollMs - (data.offsetMs ?? 0);
    const view: ClipView = {
      width: waveformWidth,
      height: waveformHeight,
      durationMs: data.durationMs,
      scrollMs: clipScrollMs,
      zoom: pixelsPerSecond,
    };

    ctx.save();
    ctx.beginPath();
    ctx.rect(waveformX, y, waveformWidth, waveformHeight);
    ctx.clip();
    ctx.translate(waveformX, y);

    if (data.peaks && data.peaks.length > 0) {
      const clipX = Math.round((-clipScrollMs * pixelsPerSecond) / 1000);
      const clipWidth = Math.max(1, Math.round((data.durationMs * pixelsPerSecond) / 1000));

      ctx.save();
      ctx.translate(clipX, 0);
      this.waveformDrawer.updateOptions({ waveColor: data.color ?? this.options.waveColor });
      this.waveformDrawer.draw(ctx, data.peaks, clipWidth, waveformHeight, playedPercentage, {
        startX: -clipX,
        endX: waveformWidth - clipX,
      });
      ctx.restore();
    }

    if (data.rangeFades) drawRangeFades(ctx, data.rangeFades, view);
    if (data.fades) drawFades(ctx, data.fades, view);

    if (data.regions.length > 0) {
      this.regionOverlay.drawRegions(
        ctx,
        data.regions,
        waveformWidth,
        waveformHeight,
        data.durationMs,
        clipScrollMs,
        pixelsPerSecond,
      );
    }

    for (const automation of data.automations ?? []) drawAutomation(ctx, automation, view);
    if (data.fades) drawFadeHandles(ctx, data.fades, view);

    ctx.restore();
  }

  drawHeader(
    ctx: CanvasRenderingContext2D,
    data: TrackLaneData,
    x: number,
    y: number,
    width: number,
    height: number,
  ): void {
    ctx.fillStyle = this.options.headerBackgroundColor;
    ctx.fillRect(x, y, width, height);

    ctx.strokeStyle = this.options.separatorColor;
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, width, height);

    ctx.fillStyle = data.muted ? '#ff4444' : this.options.selectedColor;
    ctx.font = `bold ${this.options.fontSize}px sans-serif`;
    ctx.textBaseline = 'top';
    ctx.fillText(data.trackName, x + 8, y + 8);

    const volumePercent = Math.round(data.volume * 100);
    ctx.fillStyle = '#888888';
    ctx.font = `${this.options.fontSize - 2}px sans-serif`;
    ctx.fillText(`Vol: ${volumePercent}%`, x + 8, y + 28);

    const tagY = y + 46;

    if (data.muted) {
      ctx.fillStyle = '#ff4444';
      ctx.font = `bold ${this.options.fontSize - 1}px sans-serif`;
      ctx.fillText('M', x + 8, tagY);
    }

    if (data.solo) {
      ctx.fillStyle = '#44ff44';
      ctx.font = `bold ${this.options.fontSize - 1}px sans-serif`;
      ctx.fillText('S', x + (data.muted ? 24 : 8), tagY);
    }
  }

  getTrackHeight(): number {
    return this.options.trackHeight;
  }
}
