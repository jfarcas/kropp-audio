import { describe, expect, it } from 'vitest';
import { EffectsChain } from '../effects-chain';
import { EventBus } from '../event-bus';
import { createMockAudioBuffer } from './test-utils';

function createChain(): EffectsChain {
  const bus = new EventBus();
  return new EffectsChain('test-track', bus);
}

describe('EffectsChain', () => {
  describe('addEffect', () => {
    it('should create effect with default params', () => {
      const chain = createChain();
      const fx = chain.addEffect('gain');
      expect(fx.type).toBe('gain');
      expect(fx.params.amount).toBe(1.0);
      expect(fx.bypassed).toBe(false);
    });

    it('should create effect with custom params', () => {
      const chain = createChain();
      const fx = chain.addEffect('gain', { amount: 0.5 });
      expect(fx.params.amount).toBe(0.5);
    });

    it('should emit effect:added event', () => {
      const bus = new EventBus();
      const chain = new EffectsChain('t1', bus);
      let emitted = false;
      bus.on('effect:added', () => {
        emitted = true;
      });
      chain.addEffect('gain');
      expect(emitted).toBe(true);
    });
  });

  describe('removeEffect', () => {
    it('should remove an effect', () => {
      const chain = createChain();
      const fx = chain.addEffect('gain');
      chain.removeEffect(fx.id);
      expect(chain.getEffect(fx.id)).toBeUndefined();
      expect(chain.getAllEffects()).toHaveLength(0);
    });

    it('should emit effect:removed event', () => {
      const bus = new EventBus();
      const chain = new EffectsChain('t1', bus);
      let emitted = false;
      bus.on('effect:removed', () => {
        emitted = true;
      });
      const fx = chain.addEffect('gain');
      chain.removeEffect(fx.id);
      expect(emitted).toBe(true);
    });

    it('should do nothing for non-existent effect', () => {
      const chain = createChain();
      expect(() => chain.removeEffect('nope')).not.toThrow();
    });
  });

  describe('getAllEffects', () => {
    it('should return effects in order', () => {
      const chain = createChain();
      const fx1 = chain.addEffect('gain');
      const fx2 = chain.addEffect('normalize');
      const fx3 = chain.addEffect('compressor');
      expect(chain.getAllEffects()).toEqual([fx1, fx2, fx3]);
    });
  });

  describe('updateEffectParams', () => {
    it('should update params', () => {
      const chain = createChain();
      const fx = chain.addEffect('gain', { amount: 1.0 });
      chain.updateEffectParams(fx.id, { amount: 0.3 });
      expect(chain.getEffect(fx.id)?.params.amount).toBe(0.3);
    });

    it('should emit effect:updated event', () => {
      const bus = new EventBus();
      const chain = new EffectsChain('t1', bus);
      let emitted = false;
      bus.on('effect:updated', () => {
        emitted = true;
      });
      const fx = chain.addEffect('gain');
      chain.updateEffectParams(fx.id, { amount: 0.5 });
      expect(emitted).toBe(true);
    });
  });

  describe('setBypassed', () => {
    it('should toggle bypass', () => {
      const chain = createChain();
      const fx = chain.addEffect('gain');
      chain.setBypassed(fx.id, true);
      expect(chain.getEffect(fx.id)?.bypassed).toBe(true);
    });

    it('should emit effect:bypassed event', () => {
      const bus = new EventBus<Record<string, unknown>>();
      const chain = new EffectsChain('t1', bus);
      let bypassed = false;
      bus.on('effect:bypassed', (e) => {
        bypassed = (e as { bypassed: boolean }).bypassed;
      });
      const fx = chain.addEffect('gain');
      chain.setBypassed(fx.id, true);
      expect(bypassed).toBe(true);
    });
  });

  describe('moveEffect', () => {
    it('should change order', () => {
      const chain = createChain();
      const fx1 = chain.addEffect('gain');
      const fx2 = chain.addEffect('normalize');
      const fx3 = chain.addEffect('compressor');
      chain.moveEffect(fx1.id, 2);
      expect(chain.getAllEffects()).toEqual([fx2, fx3, fx1]);
    });

    it('should clamp to end if index too large', () => {
      const chain = createChain();
      const fx1 = chain.addEffect('gain');
      const fx2 = chain.addEffect('normalize');
      chain.moveEffect(fx1.id, 99);
      expect(chain.getAllEffects()).toEqual([fx2, fx1]);
    });

    it('should do nothing for non-existent effect', () => {
      const chain = createChain();
      expect(() => chain.moveEffect('nope', 0)).not.toThrow();
    });
  });

  describe('applyEffects', () => {
    it('should apply gain effect', () => {
      const chain = createChain();
      chain.addEffect('gain', { amount: 0.5 });
      const buf = createMockAudioBuffer({ length: 100, sampleRate: 44100, fill: 1.0 });
      const result = chain.applyEffects(buf);
      expect(result).not.toBe(buf);
      expect(result.getChannelData(0)[0]).toBeCloseTo(0.5, 5);
      expect(buf.getChannelData(0)[0]).toBeCloseTo(1.0, 5);
    });

    it('should apply fade-in with linear curve', () => {
      const chain = createChain();
      chain.addEffect('fade-in', { durationMs: 1000, curve: 0 });
      const buf = createMockAudioBuffer({ length: 44100, sampleRate: 44100, fill: 1.0 });
      const result = chain.applyEffects(buf);
      const data = result.getChannelData(0);
      expect(data[0]).toBeCloseTo(0, 5);
      expect(data[44099]).toBeCloseTo(1.0, 3);
      expect(data[22050]).toBeCloseTo(0.5, 1);
    });

    it('should apply fade-in with exponential curve', () => {
      const chain = createChain();
      chain.addEffect('fade-in', { durationMs: 1000, curve: 1 });
      const buf = createMockAudioBuffer({ length: 44100, sampleRate: 44100, fill: 1.0 });
      const result = chain.applyEffects(buf);
      const data = result.getChannelData(0);
      expect(data[0]).toBeCloseTo(0, 5);
      expect(data[44099]).toBeCloseTo(1.0, 3);
      const mid = data[22050];
      expect(mid).toBeLessThan(0.3);
    });

    it('should apply fade-in with s-curve', () => {
      const chain = createChain();
      chain.addEffect('fade-in', { durationMs: 1000, curve: 2 });
      const buf = createMockAudioBuffer({ length: 44100, sampleRate: 44100, fill: 1.0 });
      const result = chain.applyEffects(buf);
      const data = result.getChannelData(0);
      expect(data[0]).toBeCloseTo(0, 5);
      expect(data[44099]).toBeCloseTo(1.0, 3);
    });

    it('should apply fade-out', () => {
      const chain = createChain();
      chain.addEffect('fade-out', { durationMs: 1000, curve: 0 });
      const buf = createMockAudioBuffer({ length: 44100, sampleRate: 44100, fill: 1.0 });
      const result = chain.applyEffects(buf);
      const data = result.getChannelData(0);
      expect(data[0]).toBeCloseTo(1.0, 5);
      expect(data[44099]).toBeCloseTo(0, 3);
    });

    it('should apply normalize', () => {
      const chain = createChain();
      chain.addEffect('normalize', { target: 1.0 });
      const buf = createMockAudioBuffer({ length: 100, sampleRate: 44100, fill: 0.5 });
      const result = chain.applyEffects(buf);
      const data = result.getChannelData(0);
      expect(Math.abs(data[0])).toBeCloseTo(1.0, 5);
    });

    it('should skip bypassed effects', () => {
      const chain = createChain();
      const fx = chain.addEffect('gain', { amount: 0.5 });
      chain.setBypassed(fx.id, true);
      const buf = createMockAudioBuffer({ length: 100, sampleRate: 44100, fill: 1.0 });
      const result = chain.applyEffects(buf);
      expect(result.getChannelData(0)[0]).toBeCloseTo(1.0, 5);
    });

    it('should return original buffer when no active effects', () => {
      const chain = createChain();
      const buf = createMockAudioBuffer({ length: 100, sampleRate: 44100 });
      const result = chain.applyEffects(buf);
      expect(result).toBe(buf);
    });

    it('should chain multiple effects', () => {
      const chain = createChain();
      chain.addEffect('gain', { amount: 0.5 });
      chain.addEffect('gain', { amount: 2.0 });
      const buf = createMockAudioBuffer({ length: 100, sampleRate: 44100, fill: 1.0 });
      const result = chain.applyEffects(buf);
      expect(result.getChannelData(0)[0]).toBeCloseTo(1.0, 5);
    });
  });
});
