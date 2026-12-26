import type { Automation, AutomationPoint, Track } from '@kropp-audio/core';
import { addCurveToPath, type ClipView, getClipX, strokeOverWaveform } from './clip-view';

export type AutomatedParameter = 'volume' | 'pan';

export interface AutomationDrawInfo {
  parameter: AutomatedParameter;
  automation: Automation;
  /** Shows the points. */
  isEditable: boolean;
}

interface Scale {
  top: number;
  bottom: number;
  /** What is heard without points. */
  neutral: number;
  color: string;
}

const SCALES: Record<AutomatedParameter, Scale> = {
  volume: { top: 2, bottom: 0, neutral: 1, color: '#ffe14d' },
  pan: { top: -1, bottom: 1, neutral: 0, color: '#7df9ff' },
};

/** Leaves room for the points at the limits, below the fade handles. */
const MARGIN = 18;
const MAX_MARGIN_RATIO = 0.25;
const LINE_WIDTH = 2;
const POINT_RADIUS = 5;
/** Distance to the middle of a point where pressing grabs it. */
const POINT_REACH = 9;

export function getAutomation(track: Track, parameter: AutomatedParameter): Automation {
  return parameter === 'volume' ? track.volumeAutomationPoints : track.panAutomationPoints;
}

function getMargin(height: number): number {
  return Math.min(MARGIN, height * MAX_MARGIN_RATIO);
}

function getValueY(parameter: AutomatedParameter, value: number, height: number): number {
  const { top, bottom } = SCALES[parameter];
  const margin = getMargin(height);
  return margin + ((value - top) / (bottom - top)) * (height - 2 * margin);
}

/** `y` is measured from the top of the lane. In the margins, the value is out of the limits. */
export function getValueAtY(parameter: AutomatedParameter, y: number, height: number): number {
  const { top, bottom } = SCALES[parameter];
  const margin = getMargin(height);
  return top + ((y - margin) / (height - 2 * margin)) * (bottom - top);
}

export function limitValue(parameter: AutomatedParameter, value: number): number {
  const { top, bottom } = SCALES[parameter];
  return Math.max(Math.min(top, bottom), Math.min(value, Math.max(top, bottom)));
}

export function drawAutomation(
  ctx: CanvasRenderingContext2D,
  { parameter, automation, isEditable }: AutomationDrawInfo,
  view: ClipView,
): void {
  const { neutral, color } = SCALES[parameter];
  const getY = (value: number) => getValueY(parameter, value, view.height);
  const line = new Path2D();
  const curve = automation.toCurve();
  if (curve) {
    curve.forEach(({ startMs, shape, valueAt }, i) => {
      const start = Math.max(0, startMs);
      const end = Math.min(curve[i + 1]?.startMs ?? view.durationMs, view.durationMs);
      addCurveToPath(line, view, start, end, shape !== 'curved', (ms) => getY(valueAt(ms)));
    });
  } else {
    addCurveToPath(line, view, 0, view.durationMs, true, () => getY(neutral));
  }
  strokeOverWaveform(ctx, line, color, LINE_WIDTH);
  if (!isEditable) return;

  for (const { timeMs, value } of automation.getPoints()) {
    const x = getClipX(view, timeMs);
    if (x < -POINT_RADIUS || x > view.width + POINT_RADIUS) continue;
    const circle = new Path2D();
    circle.arc(x, getY(value), POINT_RADIUS, 0, 2 * Math.PI);
    strokeOverWaveform(ctx, circle, color, 1);
    ctx.fillStyle = color;
    ctx.fill(circle);
  }
}

/**
 * The nearest point that can be grabbed, or the one that is drawn on top. `x` and `y` are measured
 * from the top left corner of the waveform.
 */
export function findAutomationPoint(
  parameter: AutomatedParameter,
  automation: Automation,
  view: ClipView,
  x: number,
  y: number,
): AutomationPoint | undefined {
  let nearest: AutomationPoint | undefined;
  let shortest = POINT_REACH;
  for (const point of automation.getPoints()) {
    if (point.timeMs < 0 || point.timeMs > view.durationMs) continue;
    const pointY = getValueY(parameter, point.value, view.height);
    const distance = Math.hypot(x - getClipX(view, point.timeMs), y - pointY);
    if (distance > shortest) continue;
    nearest = point;
    shortest = distance;
  }
  return nearest;
}
