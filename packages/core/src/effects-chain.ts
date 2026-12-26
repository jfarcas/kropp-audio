import type { Effect, EffectType } from './effects';
import { DEFAULT_EFFECT_PARAMS } from './effects';
import type { IEventBus } from './event-bus';
import type { ApplyEdit } from './undo-stack';

export class EffectsChain {
  private effects: Map<string, Effect> = new Map();
  private order: string[] = [];
  private eventBus: IEventBus<Record<string, unknown>>;
  private trackId: string;
  private applyEdit: ApplyEdit;

  /** Without `applyEdit`, the changes are not added to any history. */
  constructor(
    trackId: string,
    eventBus: IEventBus<Record<string, unknown>>,
    applyEdit: ApplyEdit = (_description, execute) => execute(),
  ) {
    this.trackId = trackId;
    this.eventBus = eventBus;
    this.applyEdit = applyEdit;
  }

  addEffect(type: EffectType, params?: Partial<Record<string, number>>): Effect {
    const id = createEffectId();
    const base = { ...DEFAULT_EFFECT_PARAMS[type] };
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined) base[k] = v;
      }
    }
    const effect: Effect = {
      id,
      type,
      params: base,
      bypassed: false,
    };
    const index = this.order.length;
    this.applyEdit(
      'add-effect',
      () => this.insertEffect(effect, index),
      () => this.deleteEffect(effect),
    );
    return effect;
  }

  /** Appends copies of the effects of another chain. Does not emit events. */
  copyFrom(source: EffectsChain): void {
    for (const effect of source.getAllEffects()) {
      const id = createEffectId();
      this.effects.set(id, { ...effect, id, params: { ...effect.params } });
      this.order.push(id);
    }
  }

  removeEffect(effectId: string): void {
    const effect = this.effects.get(effectId);
    if (!effect) return;
    const index = this.order.indexOf(effectId);
    this.applyEdit(
      'remove-effect',
      () => this.deleteEffect(effect),
      () => this.insertEffect(effect, index),
    );
  }

  private insertEffect(effect: Effect, index: number): void {
    this.effects.set(effect.id, effect);
    this.order.splice(index, 0, effect.id);
    this.eventBus.emit('effect:added', { trackId: this.trackId, effect });
  }

  private deleteEffect(effect: Effect): void {
    this.effects.delete(effect.id);
    this.order = this.order.filter((id) => id !== effect.id);
    this.eventBus.emit('effect:removed', { trackId: this.trackId, effect });
  }

  getEffect(effectId: string): Effect | undefined {
    return this.effects.get(effectId);
  }

  getAllEffects(): Effect[] {
    return this.order
      .map((id) => this.effects.get(id))
      .filter((effect): effect is Effect => effect !== undefined);
  }

  updateEffectParams(effectId: string, params: Partial<Record<string, number>>): void {
    const effect = this.effects.get(effectId);
    if (!effect) return;
    const previous = effect.params;
    const updated = { ...previous };
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined) updated[k] = v;
    }
    if (Object.keys(updated).every((k) => updated[k] === previous[k])) return;

    const apply = (value: Record<string, number>) => {
      effect.params = value;
      this.eventBus.emit('effect:updated', { trackId: this.trackId, effect });
    };
    this.applyEdit(
      'update-effect',
      () => apply(updated),
      () => apply(previous),
      `${effectId}:${Object.keys(params).join()}`,
    );
  }

  setBypassed(effectId: string, bypassed: boolean): void {
    const effect = this.effects.get(effectId);
    if (!effect || effect.bypassed === bypassed) return;
    const apply = (value: boolean) => {
      effect.bypassed = value;
      this.eventBus.emit('effect:bypassed', { trackId: this.trackId, effect, bypassed: value });
    };
    this.applyEdit(
      'bypass-effect',
      () => apply(bypassed),
      () => apply(!bypassed),
    );
  }

  moveEffect(effectId: string, newIndex: number): void {
    const oldIndex = this.order.indexOf(effectId);
    if (oldIndex === -1) return;
    const previous = this.order;
    const moved = previous.filter((id) => id !== effectId);
    moved.splice(newIndex, 0, effectId);
    if (moved.every((id, i) => id === previous[i])) return;

    this.applyEdit(
      'move-effect',
      () => {
        this.order = [...moved];
      },
      () => {
        this.order = [...previous];
      },
    );
  }

  get hasActiveEffects(): boolean {
    return this.getActiveEffects().length > 0;
  }

  private getActiveEffects(): Effect[] {
    return this.getAllEffects().filter((fx) => !fx.bypassed);
  }

  applyEffects(audioBuffer: AudioBuffer): AudioBuffer {
    const activeEffects = this.getActiveEffects();
    if (activeEffects.length === 0) return audioBuffer;

    const result = copyAudioBuffer(audioBuffer);

    for (const effect of activeEffects) {
      this.applyEffect(result, effect);
    }

    return result;
  }

  private applyEffect(buffer: AudioBuffer, effect: Effect): void {
    switch (effect.type) {
      case 'gain':
        this.applyGain(buffer, effect.params.amount);
        break;
      case 'fade-in':
        this.applyFadeIn(buffer, effect.params.durationMs, effect.params.curve);
        break;
      case 'fade-out':
        this.applyFadeOut(buffer, effect.params.durationMs, effect.params.curve);
        break;
      case 'normalize':
        this.applyNormalize(buffer, effect.params.target);
        break;
      case 'eq':
        this.applySimpleEQ(buffer, effect.params.low, effect.params.mid, effect.params.high);
        break;
      case 'compressor':
        this.applySimpleCompressor(buffer, effect.params.threshold, effect.params.ratio);
        break;
    }
  }

  private applyGain(buffer: AudioBuffer, amount: number): void {
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < data.length; i++) {
        data[i] *= amount;
      }
    }
  }

  private applyFadeIn(buffer: AudioBuffer, durationMs: number, curve: number): void {
    const fadeSamples = Math.min(
      Math.floor((durationMs * buffer.sampleRate) / 1000),
      buffer.length,
    );
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < fadeSamples; i++) {
        const t = i / fadeSamples;
        data[i] *= this.getFadeValue(t, curve);
      }
    }
  }

  private applyFadeOut(buffer: AudioBuffer, durationMs: number, curve: number): void {
    const fadeSamples = Math.min(
      Math.floor((durationMs * buffer.sampleRate) / 1000),
      buffer.length,
    );
    const startSample = buffer.length - fadeSamples;
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < fadeSamples; i++) {
        const t = 1 - i / fadeSamples;
        data[startSample + i] *= this.getFadeValue(t, curve);
      }
    }
  }

  private getFadeValue(t: number, curve: number): number {
    switch (curve) {
      case 1:
        return t * t;
      case 2:
        return (1 - Math.cos(t * Math.PI)) / 2;
      default:
        return t;
    }
  }

  private applyNormalize(buffer: AudioBuffer, target: number): void {
    let maxAmp = 0;
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < data.length; i++) {
        maxAmp = Math.max(maxAmp, Math.abs(data[i]));
      }
    }
    if (maxAmp > 0) {
      const scale = target / maxAmp;
      this.applyGain(buffer, scale);
    }
  }

  private applySimpleEQ(buffer: AudioBuffer, low: number, mid: number, high: number): void {
    const lowRatio = 10 ** (low / 20);
    const midRatio = 10 ** (mid / 20);
    const highRatio = 10 ** (high / 20);

    const lowEnd = Math.floor((300 * buffer.length) / buffer.sampleRate);
    const highStart = Math.floor((3000 * buffer.length) / buffer.sampleRate);

    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < buffer.length; i++) {
        if (i < lowEnd) data[i] *= lowRatio;
        else if (i < highStart) data[i] *= midRatio;
        else data[i] *= highRatio;
      }
    }
  }

  private applySimpleCompressor(buffer: AudioBuffer, threshold: number, ratio: number): void {
    const thresholdLinear = 10 ** (threshold / 20);
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < data.length; i++) {
        const abs = Math.abs(data[i]);
        if (abs > thresholdLinear) {
          const sign = data[i] > 0 ? 1 : -1;
          const excess = abs - thresholdLinear;
          data[i] = sign * (thresholdLinear + excess / ratio);
        }
      }
    }
  }
}

function createEffectId(): string {
  return `fx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function copyAudioBuffer(source: AudioBuffer): AudioBuffer {
  const copy = new AudioBuffer({
    length: source.length,
    sampleRate: source.sampleRate,
    numberOfChannels: source.numberOfChannels,
  });
  for (let ch = 0; ch < source.numberOfChannels; ch++) {
    copy.copyToChannel(source.getChannelData(ch), ch);
  }
  return copy;
}
