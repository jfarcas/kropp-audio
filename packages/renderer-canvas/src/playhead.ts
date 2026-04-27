export interface PlayheadOptions {
  color: string;
  width: number;
  showHead: boolean;
  headSize: number;
}

const DEFAULT_OPTIONS: PlayheadOptions = {
  color: '#ff0000',
  width: 2,
  showHead: true,
  headSize: 8,
};

export class Playhead {
  private options: PlayheadOptions;

  constructor(options?: Partial<PlayheadOptions>) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
  }

  draw(ctx: CanvasRenderingContext2D, x: number, height: number): void {
    ctx.fillStyle = this.options.color;
    ctx.fillRect(x - this.options.width / 2, 0, this.options.width, height);

    if (this.options.showHead) {
      const size = this.options.headSize;
      ctx.beginPath();
      ctx.moveTo(x - size / 2, 0);
      ctx.lineTo(x + size / 2, 0);
      ctx.lineTo(x, size);
      ctx.closePath();
      ctx.fill();
    }
  }
}
