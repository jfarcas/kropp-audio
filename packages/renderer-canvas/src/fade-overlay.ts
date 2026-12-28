import { type Fades, getRangeFadeValue, type RangeFade } from '@kropp-audio/core';
import { addCurveToPath, type ClipView, getClipX, strokeOverWaveform } from './clip-view';

export type FadeSide = 'in' | 'out';

const SHADE_COLOR = 'rgba(0, 0, 0, 0.6)';
const CURVE_COLOR = '#ffffff';
const CURVE_WIDTH = 1.5;
const HANDLE_COLOR = '#ffffff';
const HANDLE_BORDER_COLOR = '#000000';
const HANDLE_SIZE = 12;
/** Around the handle, where pressing also grabs it. */
const HANDLE_REACH = 3;

/** A fade that is longer than the clip sounds as long as the clip. */
export function getHeardFade(fadeMs: number, durationMs: number): number {
  return Math.max(0, Math.min(fadeMs, durationMs));
}

/** Draws the fades at the edges of the clip. */
export function drawFades(ctx: CanvasRenderingContext2D, fades: Fades, view: ClipView): void {
  const { durationMs } = view;
  const { fadeInCurve, fadeOutCurve } = fades;
  const fadeInMs = getHeardFade(fades.fadeInMs, durationMs);
  const startMs = durationMs - getHeardFade(fades.fadeOutMs, durationMs);
  drawRangeFades(
    ctx,
    [
      { startMs: 0, endMs: fadeInMs, direction: 'in', curve: fadeInCurve },
      { startMs, endMs: durationMs, direction: 'out', curve: fadeOutCurve },
    ],
    view,
  );
}

/** Shades the audio that each fade takes away, which is what is above its curve. */
export function drawRangeFades(
  ctx: CanvasRenderingContext2D,
  fades: readonly RangeFade[],
  view: ClipView,
): void {
  for (const fade of fades) drawFade(ctx, fade, view);
}

function drawFade(ctx: CanvasRenderingContext2D, fade: RangeFade, view: ClipView): void {
  const { startMs, endMs, curve } = fade;
  const startX = getClipX(view, startMs);
  const endX = getClipX(view, endMs);
  if (startX >= endX || endX <= 0 || startX >= view.width) return;

  const line = new Path2D();
  addCurveToPath(line, view, startMs, endMs, curve === 'linear', (timeMs) => {
    return (1 - getRangeFadeValue(fade, timeMs)) * view.height;
  });

  const shade = new Path2D(line);
  shade.lineTo(endX, 0);
  shade.lineTo(startX, 0);
  ctx.fillStyle = SHADE_COLOR;
  ctx.fill(shade);
  strokeOverWaveform(ctx, line, CURVE_COLOR, CURVE_WIDTH);
}

export function drawFadeHandles(ctx: CanvasRenderingContext2D, fades: Fades, view: ClipView): void {
  for (const side of ['out', 'in'] as const) {
    const x = getHandleX(side, fades, view) - HANDLE_SIZE / 2;
    ctx.fillStyle = HANDLE_BORDER_COLOR;
    ctx.fillRect(x - 1, 0, HANDLE_SIZE + 2, HANDLE_SIZE + 1);
    ctx.fillStyle = HANDLE_COLOR;
    ctx.fillRect(x, 0, HANDLE_SIZE, HANDLE_SIZE);
  }
}

/** `x` and `y` are measured from the top left corner of the waveform. */
export function findFadeHandle(
  fades: Fades,
  view: ClipView,
  x: number,
  y: number,
): FadeSide | undefined {
  if (y < 0 || y > HANDLE_SIZE + HANDLE_REACH) return undefined;
  const distanceTo = (side: FadeSide) => Math.abs(x - getHandleX(side, fades, view));
  const nearest = distanceTo('in') <= distanceTo('out') ? 'in' : 'out';
  return distanceTo(nearest) <= HANDLE_SIZE / 2 + HANDLE_REACH ? nearest : undefined;
}

/** The middle of the handle, which is always whole inside the clip. */
function getHandleX(side: FadeSide, fades: Fades, view: ClipView): number {
  const { durationMs } = view;
  const timeMs =
    side === 'in'
      ? getHeardFade(fades.fadeInMs, durationMs)
      : durationMs - getHeardFade(fades.fadeOutMs, durationMs);
  const minX = getClipX(view, 0) + HANDLE_SIZE / 2;
  const maxX = getClipX(view, durationMs) - HANDLE_SIZE / 2;
  return Math.max(minX, Math.min(getClipX(view, timeMs), maxX));
}
