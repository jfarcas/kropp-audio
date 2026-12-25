import type { Effect, EffectType } from './effects';
import { DEFAULT_EFFECT_PARAMS } from './effects';
import type { IEventBus } from './event-bus';

export class EffectsChain {
  private effects: Map<string, Effect> = new Map();
  private order: string[] = [];
  private eventBus: IEventBus<Record<string, unknown>>;
  private trackId: string;

  constructor(trackId: string, eventBus: IEventBus<Record<string, unknown>>) {
    this.trackId = trackId;
    this.eventBus = eventBus;
  }

  addEffect(type: EffectType, params?: Partial<Record<string, number>>): Effect {
    const id = `fx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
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
    this.effects.set(id, effect);
    this.order.push(id);
    this.eventBus.emit('effect:added', { trackId: this.trackId, effect });
    return effect;
  }

  removeEffect(effectId: string): void {
    const effect = this.effects.get(effectId);
    if (!effect) return;
    this.effects.delete(effectId);
    this.order = this.order.filter((id) => id !== effectId);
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
    const updated = { ...effect.params };
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined) updated[k] = v;
    }
    effect.params = updated;
    this.eventBus.emit('effect:updated', { trackId: this.trackId, effect });
  }

  setBypassed(effectId: string, bypassed: boolean): void {
    const effect = this.effects.get(effectId);
    if (!effect) return;
    effect.bypassed = bypassed;
    this.eventBus.emit('effect:bypassed', { trackId: this.trackId, effect, bypassed });
  }

  moveEffect(effectId: string, newIndex: number): void {
    const oldIndex = this.order.indexOf(effectId);
    if (oldIndex === -1) return;
    this.order.splice(oldIndex, 1);
    this.order.splice(Math.min(newIndex, this.order.length), 0, effectId);
  }

  applyEffects(audioBuffer: AudioBuffer): AudioBuffer {
    const activeEffects = this.getAllEffects().filter((fx) => !fx.bypassed);
    if (activeEffects.length === 0) return audioBuffer;

    const sampleRate = audioBuffer.sampleRate;
    const numChannels = audioBuffer.numberOfChannels;
    const length = audioBuffer.length;

    const result = createAudioBufferCopy(audioBuffer, numChannels, length, sampleRate);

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

function createAudioBufferCopy(
  source: AudioBuffer,
  numChannels: number,
  length: number,
  sampleRate: number,
): AudioBuffer {
  const channelData: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    const data = new Float32Array(length);
    data.set(source.getChannelData(ch));
    channelData.push(data);
  }
  return {
    length,
    sampleRate,
    numberOfChannels: numChannels,
    duration: length / sampleRate,
    getChannelData: (ch: number) => channelData[ch],
    copyFromChannel: (dest: Float32Array, ch: number, start?: number) => {
      dest.set(channelData[ch].subarray(start ?? 0, (start ?? 0) + dest.length));
    },
    copyToChannel: (source: Float32Array, ch: number, start?: number) => {
      channelData[ch].set(source, start ?? 0);
    },
  } as AudioBuffer;
}
