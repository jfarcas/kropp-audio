export type EffectType =
  | 'gain'
  | 'pan'
  | 'fade-in'
  | 'fade-out'
  | 'eq'
  | 'compressor'
  | 'normalize';

export interface EffectConfig {
  type: EffectType;
  params: Record<string, number>;
  bypassed: boolean;
}

export interface Effect extends EffectConfig {
  readonly id: string;
}

export const DEFAULT_EFFECT_PARAMS: Record<EffectType, Record<string, number>> = {
  gain: { amount: 1.0 },
  pan: { amount: 0.0 },
  'fade-in': { durationMs: 1000, curve: 0 },
  'fade-out': { durationMs: 1000, curve: 0 },
  eq: { low: 0, mid: 0, high: 0 },
  compressor: { threshold: -20, ratio: 4, attack: 0.003, release: 0.25 },
  normalize: { target: 1.0 },
};
