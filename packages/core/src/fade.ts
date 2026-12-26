export type FadeCurve = 'linear' | 'exponential' | 's-curve';

/** They belong to the start and the end that the clip has at each moment. */
export interface Fades {
  fadeInMs: number;
  fadeInCurve: FadeCurve;
  fadeOutMs: number;
  fadeOutCurve: FadeCurve;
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
