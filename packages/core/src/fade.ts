import type { TimeRange } from './types';

export type FadeCurve = 'linear' | 'exponential' | 's-curve';

/** A fade in goes from silence to the level of the audio, and a fade out the other way. */
export type FadeDirection = 'in' | 'out';

/** They belong to the start and the end that the clip has at each moment. */
export interface Fades {
  fadeInMs: number;
  fadeInCurve: FadeCurve;
  fadeOutMs: number;
  fadeOutCurve: FadeCurve;
}

/** A fade of a part of the clip, in clip time. The audio around it does not change. */
export interface RangeFade extends TimeRange {
  direction: FadeDirection;
  curve: FadeCurve;
}

/** The effects have only numeric parameters, so they give the position of the curve in this list. */
export const FADE_CURVES: readonly FadeCurve[] = ['linear', 'exponential', 's-curve'];

/** Level of a fade, for a `t` that goes from 0 in silence to 1. */
export function getFadeValue(t: number, curve: FadeCurve): number {
  switch (curve) {
    case 'exponential':
      return t * t;
    case 's-curve':
      return (1 - Math.cos(t * Math.PI)) / 2;
    default:
      return t;
  }
}

/** Level of a fade at a time inside its range. */
export function getRangeFadeValue(fade: RangeFade, timeMs: number): number {
  const { startMs, endMs, direction, curve } = fade;
  const elapsedMs = direction === 'in' ? timeMs - startMs : endMs - timeMs;
  return getFadeValue(elapsedMs / (endMs - startMs), curve);
}
