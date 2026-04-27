export interface TimeRulerOptions {
  height: number;
  backgroundColor: string;
  textColor: string;
  fontSize: number;
  tickColor: string;
  majorTickHeight: number;
  minorTickHeight: number;
}

const DEFAULT_OPTIONS: TimeRulerOptions = {
  height: 30,
  backgroundColor: '#2a2a3e',
  textColor: '#888888',
  fontSize: 11,
  tickColor: '#555555',
  majorTickHeight: 12,
  minorTickHeight: 6,
};

export class TimeRuler {
  private options: TimeRulerOptions;

  constructor(options?: Partial<TimeRulerOptions>) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
  }

  draw(
    ctx: CanvasRenderingContext2D,
    width: number,
    durationMs: number,
    scrollMs: number,
    zoom: number,
  ): void {
    ctx.fillStyle = this.options.backgroundColor;
    ctx.fillRect(0, 0, width, this.options.height);

    if (durationMs <= 0) return;

    const pixelsPerMs = zoom / 1000;
    const { majorMs, minorMs } = TimeRuler.calculateTickInterval(pixelsPerMs);

    const startMs = scrollMs;
    const endMs = scrollMs + width / pixelsPerMs;

    const firstMinorTick = Math.floor(startMs / minorMs) * minorMs;

    for (let ms = firstMinorTick; ms <= endMs; ms += minorMs) {
      const x = (ms - scrollMs) * pixelsPerMs;
      if (x < 0 || x > width) continue;

      const isMajor =
        Math.abs(ms % majorMs) < minorMs * 0.01 ||
        Math.abs((ms % majorMs) - majorMs) < minorMs * 0.01;

      if (isMajor) {
        ctx.strokeStyle = this.options.tickColor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, this.options.height - this.options.majorTickHeight);
        ctx.lineTo(x, this.options.height);
        ctx.stroke();

        const label = TimeRuler.formatTime(ms);
        ctx.fillStyle = this.options.textColor;
        ctx.font = `${this.options.fontSize}px monospace`;
        ctx.textBaseline = 'bottom';
        ctx.fillText(label, x + 3, this.options.height - this.options.majorTickHeight - 2);
      } else {
        ctx.strokeStyle = this.options.tickColor;
        ctx.lineWidth = 0.5;
        ctx.beginPath();
        ctx.moveTo(x, this.options.height - this.options.minorTickHeight);
        ctx.lineTo(x, this.options.height);
        ctx.stroke();
      }
    }
  }

  static formatTime(ms: number): string {
    if (ms < 0) ms = 0;
    const totalSeconds = ms / 1000;
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = Math.floor(totalSeconds % 60);
    const milliseconds = Math.floor(ms % 1000);

    if (hours > 0) {
      return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    }
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(milliseconds).padStart(3, '0')}`;
  }

  static calculateTickInterval(pixelsPerMs: number): { majorMs: number; minorMs: number } {
    const pixelsPerSecond = pixelsPerMs * 1000;

    if (pixelsPerSecond < 5) {
      return { majorMs: 10000, minorMs: 1000 };
    }
    if (pixelsPerSecond < 50) {
      return { majorMs: 1000, minorMs: 100 };
    }
    if (pixelsPerSecond < 200) {
      return { majorMs: 500, minorMs: 100 };
    }
    if (pixelsPerSecond < 500) {
      return { majorMs: 100, minorMs: 10 };
    }
    return { majorMs: 100, minorMs: 10 };
  }
}
