import { type RegionDrawInfo, RegionOverlay } from './region-overlay';
import { WaveformDrawer } from './waveform-drawer';

export interface TrackLaneData {
  trackId: string;
  trackName: string;
  peaks?: Float32Array[];
  durationMs: number;
  regions: RegionDrawInfo[];
  volume: number;
  muted: boolean;
  solo: boolean;
  color?: string;
}

export interface TrackLaneOptions {
  trackHeight: number;
  headerWidth: number;
  headerBackgroundColor: string;
  separatorColor: string;
  selectedColor: string;
  fontSize: number;
}

const DEFAULT_OPTIONS: TrackLaneOptions = {
  trackHeight: 120,
  headerWidth: 150,
  headerBackgroundColor: '#1e1e32',
  separatorColor: '#333355',
  selectedColor: '#4a90d9',
  fontSize: 12,
};

export class TrackLane {
  private waveformDrawer: WaveformDrawer;
  private regionOverlay: RegionOverlay;
  private options: TrackLaneOptions;

  constructor(options?: Partial<TrackLaneOptions>) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.waveformDrawer = new WaveformDrawer();
    this.regionOverlay = new RegionOverlay();
  }

  draw(
    ctx: CanvasRenderingContext2D,
    data: TrackLaneData,
    x: number,
    y: number,
    width: number,
    playedPercentage?: number,
    scrollMs?: number,
    zoom?: number,
  ): void {
    ctx.fillStyle = this.options.separatorColor;
    ctx.fillRect(x, y + this.options.trackHeight - 1, width, 1);

    const headerWidth = this.options.headerWidth;
    this.drawHeader(ctx, data, x, y, headerWidth, this.options.trackHeight);

    const waveformX = x + headerWidth;
    const waveformWidth = width - headerWidth;
    const waveformHeight = this.options.trackHeight;

    if (waveformWidth <= 0) return;

    ctx.save();
    ctx.beginPath();
    ctx.rect(waveformX, y, waveformWidth, waveformHeight);
    ctx.clip();

    if (data.peaks && data.peaks.length > 0) {
      this.waveformDrawer.draw(ctx, data.peaks, waveformWidth, waveformHeight, playedPercentage);
    }

    if (data.regions.length > 0 && scrollMs != null && zoom != null) {
      this.regionOverlay.drawRegions(
        ctx,
        data.regions,
        waveformWidth,
        waveformHeight,
        data.durationMs,
        scrollMs,
        zoom,
      );
    }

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
