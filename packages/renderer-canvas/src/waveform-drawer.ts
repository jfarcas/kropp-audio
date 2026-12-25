export interface WaveformDrawerOptions {
  waveColor: string;
  waveColorRight?: string;
  backgroundColor: string;
  centerLineColor?: string;
  barWidth?: number;
  barGap?: number;
  barRadius?: number;
  peakOpacity?: number;
  progressColor?: string;
}

const DEFAULT_OPTIONS: WaveformDrawerOptions = {
  waveColor: '#4a90d9',
  backgroundColor: '#1a1a2e',
  barWidth: 0,
  barGap: 0,
  barRadius: 0,
  peakOpacity: 0.5,
};

export interface VisibleRange {
  startX: number;
  endX: number;
}

export class WaveformDrawer {
  private options: WaveformDrawerOptions;

  constructor(options?: Partial<WaveformDrawerOptions>) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
  }

  /** `visibleRange` limits the drawing to that part of the width. */
  draw(
    ctx: CanvasRenderingContext2D,
    peaks: Float32Array[],
    width: number,
    height: number,
    playedPercentage?: number,
    visibleRange?: VisibleRange,
  ): void {
    ctx.fillStyle = this.options.backgroundColor;
    ctx.fillRect(0, 0, width, height);

    const channelCount = peaks.length;
    if (channelCount === 0) return;

    if (channelCount === 1) {
      this.drawChannel(ctx, peaks[0], 0, 0, width, height, playedPercentage, visibleRange);
    } else {
      const halfHeight = height / 2;
      const separatorHeight = 1;
      this.drawChannel(
        ctx,
        peaks[0],
        0,
        0,
        width,
        halfHeight - separatorHeight / 2,
        playedPercentage,
        visibleRange,
      );

      if (this.options.centerLineColor) {
        ctx.fillStyle = this.options.centerLineColor;
        ctx.fillRect(0, halfHeight - separatorHeight / 2, width, separatorHeight);
      }

      const savedColor = this.options.waveColor;
      if (this.options.waveColorRight) {
        this.options.waveColor = this.options.waveColorRight;
      }
      this.drawChannel(
        ctx,
        peaks[1],
        0,
        halfHeight + separatorHeight / 2,
        width,
        halfHeight - separatorHeight / 2,
        playedPercentage,
        visibleRange,
      );
      this.options.waveColor = savedColor;
    }
  }

  drawChannel(
    ctx: CanvasRenderingContext2D,
    channelData: Float32Array,
    x: number,
    y: number,
    width: number,
    height: number,
    playedPercentage?: number,
    visibleRange?: VisibleRange,
  ): void {
    if (channelData.length === 0 || width <= 0 || height <= 0) return;

    const barWidth = this.options.barWidth ?? 0;
    const barGap = this.options.barGap ?? 0;
    const barRadius = this.options.barRadius ?? 0;
    const centerY = y + height / 2;
    const maxBarHeight = height / 2;

    const step = barWidth > 0 ? barWidth + barGap : 1;
    const totalSteps = Math.min(Math.ceil(width / step), width);

    const playedX = playedPercentage != null ? x + width * playedPercentage : x + width;

    const firstStep = visibleRange ? Math.max(0, Math.floor((visibleRange.startX - x) / step)) : 0;
    const lastStep = visibleRange
      ? Math.min(totalSteps, Math.ceil((visibleRange.endX - x) / step))
      : totalSteps;

    for (let i = firstStep; i < lastStep; i++) {
      const px = x + i * step;
      if (px >= x + width) break;

      const firstIndex = Math.floor((i / totalSteps) * channelData.length);
      const endIndex = Math.floor(((i + 1) / totalSteps) * channelData.length);
      let amplitude = Math.abs(channelData[firstIndex]);
      for (let index = firstIndex + 1; index < endIndex; index++) {
        amplitude = Math.max(amplitude, Math.abs(channelData[index]));
      }
      const barHeight = Math.max(1, amplitude * maxBarHeight);

      if (px < playedX) {
        ctx.fillStyle = this.options.progressColor ?? this.options.waveColor;
      } else {
        ctx.fillStyle = this.options.waveColor;
      }

      if (barWidth > 0) {
        const bw = Math.min(barWidth, x + width - px);
        if (barRadius > 0) {
          this.drawRoundedBar(ctx, px, centerY - barHeight, bw, barHeight * 2, barRadius);
        } else {
          ctx.fillRect(px, centerY - barHeight, bw, barHeight * 2);
        }
      } else {
        ctx.fillRect(px, centerY - barHeight, 1, barHeight * 2);
      }
    }
  }

  updateOptions(options: Partial<WaveformDrawerOptions>): void {
    this.options = { ...this.options, ...options };
  }

  private drawRoundedBar(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    radius: number,
  ): void {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + width - r, y);
    ctx.arcTo(x + width, y, x + width, y + r, r);
    ctx.lineTo(x + width, y + height - r);
    ctx.arcTo(x + width, y + height, x + width - r, y + height, r);
    ctx.lineTo(x + r, y + height);
    ctx.arcTo(x, y + height, x, y + height - r, r);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
    ctx.fill();
  }
}
