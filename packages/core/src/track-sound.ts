import type { Clip } from './clip';
import {
  type Curve,
  constantCurve,
  constantPiece,
  getCurveValue,
  isConstant,
  mapCurve,
  multiplyCurves,
} from './curve';
import type { Effect, EffectType } from './effects';
import { FADE_CURVES, type FadeCurve, getRangeFadeValue, type RangeFade } from './fade';
import { getPeakLevel } from './peak-level';
import type { Track } from './track';

/** Everything set on a track that changes how its clip sounds, in the time of the clip. */
export interface TrackSound {
  /** The active ones, in their order. */
  effects: EffectSound[];
  /** Volume with its automation, the fades, mute and solo. */
  level: Curve;
  pan: Curve;
}

export interface EffectSound {
  id: string;
  type: EffectType;
  /** The values of the parameters of its nodes. */
  values: Curve[];
}

/** What is known of the audio of a track in a point of its chain of effects. */
interface Signal {
  /** Only measured for the effects that need it. */
  getPeak: () => number;
  /** Level of each side of a mono clip. Null if the clip is stereo. */
  sides: Sides | null;
}

type Sides = readonly [left: number, right: number];

/** Later changes in the track do not affect the result. */
export function getTrackSound(track: Track, clip: Clip, audible: boolean): TrackSound {
  const { durationMs } = clip;
  const { volume, pan: trackPan } = track;
  let signal: Signal = {
    getPeak: () => getPeakLevel(clip),
    sides: clip.channels === 1 ? [1, 1] : null,
  };
  const effects: EffectSound[] = [];
  for (const effect of track.effects.getAllEffects()) {
    if (effect.bypassed) continue;
    const { values, output } = applyEffect(effect, signal, durationMs);
    effects.push({ id: effect.id, type: effect.type, values });
    signal = output;
  }

  const panAutomation = track.panAutomationPoints.toCurve() ?? constantCurve(0);
  const pan = mapCurve(panAutomation, (value) => clamp(trackPan + value, -1, 1));
  if (!audible) return { effects, level: constantCurve(0), pan };

  const { sides } = signal;
  const level = multiplyCurves([
    constantCurve(volume),
    getFadeInCurve(track.fadeInMs, track.fadeInCurve, durationMs),
    getFadeOutCurve(track.fadeOutMs, track.fadeOutCurve, durationMs),
    ...track.rangeFades.map((fade) => getRangeFadeCurve(fade, 1, 1)),
    track.volumeAutomationPoints.toCurve() ?? constantCurve(1),
    mapCurve(pan, (value) => getPanCompensation(sides, value)),
  ]);
  return { effects, level, pan };
}

/** True if both sides of a mono clip sound the same. */
export function isCentred({ effects, pan }: TrackSound): boolean {
  const pans = [
    pan,
    ...effects.filter(({ type }) => type === 'pan').map(({ values }) => values[1]),
  ];
  return pans.every((curve) => isConstant(curve) && getCurveValue(curve, 0) === 0);
}

function applyEffect(
  { type, params }: Effect,
  signal: Signal,
  durationMs: number,
): { values: Curve[]; output: Signal } {
  const constants = (...values: number[]) => values.map(constantCurve);
  const fadeCurve = FADE_CURVES[params.curve] ?? 'linear';

  switch (type) {
    case 'gain': {
      const getPeak = () => signal.getPeak() * Math.abs(params.amount);
      return { values: constants(params.amount), output: { ...signal, getPeak } };
    }
    case 'normalize': {
      const peak = signal.getPeak();
      const gain = peak > 0 ? params.target / peak : 1;
      return { values: constants(gain), output: { ...signal, getPeak: () => peak * gain } };
    }
    case 'fade-in':
      return {
        values: [getFadeInCurve(params.durationMs, fadeCurve, durationMs)],
        output: signal,
      };
    case 'fade-out':
      return {
        values: [getFadeOutCurve(params.durationMs, fadeCurve, durationMs)],
        output: signal,
      };
    case 'pan': {
      const pan = clamp(params.amount, -1, 1);
      const sides = signal.sides && moveSides(signal.sides, pan);
      const values = constants(getPanCompensation(signal.sides, pan), pan);
      return { values, output: { ...signal, sides } };
    }
    case 'eq':
      return { values: constants(params.low, params.mid, params.high), output: signal };
    case 'compressor': {
      const threshold = clamp(params.threshold, -100, 0);
      const ratio = clamp(params.ratio, 1, 20);
      return {
        values: constants(
          threshold,
          ratio,
          clamp(params.attack, 0, 1),
          clamp(params.release, 0, 1),
          getMakeupCompensation(threshold, ratio),
        ),
        output: signal,
      };
    }
  }
}

/**
 * The compressor node raises all the audio with a gain that depends on what it does to a level of
 * 0 dB. This is the opposite gain, so the audio under the threshold keeps its level.
 */
export function getMakeupCompensation(threshold: number, ratio: number): number {
  const reductionAtFullLevel = threshold * (1 - 1 / ratio);
  return 10 ** ((0.6 * reductionAtFullLevel) / 20);
}

/**
 * The panner adds the channel it moves away to the other one. In a mono track both are the same
 * audio, so this compensates the sum to keep its level on its louder side.
 */
function getPanCompensation(sides: Sides | null, pan: number): number {
  if (!sides) return 1;
  return Math.max(...sides) / Math.max(...moveSides(sides, pan));
}

/** What a panner does to the level of each side. */
function moveSides([left, right]: Sides, pan: number): Sides {
  const angle = (Math.abs(pan) * Math.PI) / 2;
  const moved = Math.sin(angle);
  const kept = Math.cos(angle);
  return pan > 0 ? [left * kept, right + left * moved] : [left + right * moved, right * kept];
}

function getFadeInCurve(fadeMs: number, curve: FadeCurve, clipMs: number): Curve {
  const durationMs = Math.min(fadeMs, clipMs);
  if (!(durationMs > 0)) return constantCurve(1);
  return getRangeFadeCurve({ startMs: 0, endMs: durationMs, direction: 'in', curve }, 0, 1);
}

function getFadeOutCurve(fadeMs: number, curve: FadeCurve, clipMs: number): Curve {
  const durationMs = Math.min(fadeMs, clipMs);
  if (!(durationMs > 0)) return constantCurve(1);
  const startMs = clipMs - durationMs;
  return getRangeFadeCurve({ startMs, endMs: clipMs, direction: 'out', curve }, 1, 0);
}

function getRangeFadeCurve(fade: RangeFade, before: number, after: number): Curve {
  return [
    ...constantCurve(before),
    {
      startMs: fade.startMs,
      shape: fade.curve === 'linear' ? 'linear' : 'curved',
      valueAt: (timeMs) => getRangeFadeValue(fade, timeMs),
    },
    constantPiece(fade.endMs, after),
  ];
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
