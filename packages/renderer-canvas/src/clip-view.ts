/** The part of a clip that is visible in a lane. */
export interface ClipView {
  width: number;
  height: number;
  /** Length of the clip. */
  durationMs: number;
  /** Clip time at the left edge. Negative when the clip starts further to the right. */
  scrollMs: number;
  /** Pixels per second. */
  zoom: number;
}

export function getClipX({ scrollMs, zoom }: ClipView, timeMs: number): number {
  return ((timeMs - scrollMs) * zoom) / 1000;
}

export function getClipTime({ scrollMs, zoom }: ClipView, x: number): number {
  return scrollMs + (x * 1000) / zoom;
}

/** Pixels between the values that are drawn of a curve that is not straight. */
const CURVE_STEP = 2;

/** Adds the visible part of a curve to a path. */
export function addCurveToPath(
  path: Path2D,
  view: ClipView,
  startMs: number,
  endMs: number,
  isStraight: boolean,
  getY: (timeMs: number) => number,
): void {
  const startX = Math.max(0, getClipX(view, startMs));
  const endX = Math.min(view.width, getClipX(view, endMs));
  if (startX >= endX) return;

  const step = isStraight ? endX - startX : CURVE_STEP;
  for (let x = startX; x < endX; x += step) path.lineTo(x, getY(getClipTime(view, x)));
  path.lineTo(endX, getY(getClipTime(view, endX)));
}

/** With a dark edge, so that it is visible over any waveform. */
export function strokeOverWaveform(
  ctx: CanvasRenderingContext2D,
  path: Path2D,
  color: string,
  lineWidth: number,
): void {
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)';
  ctx.lineWidth = lineWidth + 2;
  ctx.stroke(path);
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.stroke(path);
}
