import { describe, expect, it } from 'vitest';
import { EffectsChain } from '../effects-chain';
import { EventBus } from '../event-bus';
import { createConstantAudioBuffer } from './browser-test-utils';

function createChain(): EffectsChain {
  return new EffectsChain('test-track', new EventBus());
}

describe('EffectsChain in a real browser', () => {
  describe('applyEffects', () => {
    it('should apply gain effect', () => {
      const chain = createChain();
      chain.addEffect('gain', { amount: 0.5 });
      const buf = createConstantAudioBuffer({ length: 100, sampleRate: 44100 });
      const result = chain.applyEffects(buf);
      expect(result).toBeInstanceOf(AudioBuffer);
      expect(result.getChannelData(0)[0]).toBeCloseTo(0.5, 5);
      expect(buf.getChannelData(0)[0]).toBeCloseTo(1.0, 5);
    });

    it('should apply fade-in with linear curve', () => {
      const chain = createChain();
      chain.addEffect('fade-in', { durationMs: 1000, curve: 0 });
      const buf = createConstantAudioBuffer({ length: 44100, sampleRate: 44100 });
      const result = chain.applyEffects(buf);
      const data = result.getChannelData(0);
      expect(data[0]).toBeCloseTo(0, 5);
      expect(data[44099]).toBeCloseTo(1.0, 3);
      expect(data[22050]).toBeCloseTo(0.5, 1);
    });

    it('should apply fade-in with exponential curve', () => {
      const chain = createChain();
      chain.addEffect('fade-in', { durationMs: 1000, curve: 1 });
      const buf = createConstantAudioBuffer({ length: 44100, sampleRate: 44100 });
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
      const buf = createConstantAudioBuffer({ length: 44100, sampleRate: 44100 });
      const result = chain.applyEffects(buf);
      const data = result.getChannelData(0);
      expect(data[0]).toBeCloseTo(0, 5);
      expect(data[44099]).toBeCloseTo(1.0, 3);
    });

    it('should apply fade-out', () => {
      const chain = createChain();
      chain.addEffect('fade-out', { durationMs: 1000, curve: 0 });
      const buf = createConstantAudioBuffer({ length: 44100, sampleRate: 44100 });
      const result = chain.applyEffects(buf);
      const data = result.getChannelData(0);
      expect(data[0]).toBeCloseTo(1.0, 5);
      expect(data[44099]).toBeCloseTo(0, 3);
    });

    it('should apply normalize', () => {
      const chain = createChain();
      chain.addEffect('normalize', { target: 1.0 });
      const buf = createConstantAudioBuffer({ length: 100, sampleRate: 44100, value: 0.5 });
      const result = chain.applyEffects(buf);
      const data = result.getChannelData(0);
      expect(Math.abs(data[0])).toBeCloseTo(1.0, 5);
    });

    it('should skip bypassed effects', () => {
      const chain = createChain();
      const fx = chain.addEffect('gain', { amount: 0.5 });
      chain.setBypassed(fx.id, true);
      const buf = createConstantAudioBuffer({ length: 100, sampleRate: 44100 });
      const result = chain.applyEffects(buf);
      expect(result.getChannelData(0)[0]).toBeCloseTo(1.0, 5);
    });

    it('should chain multiple effects', () => {
      const chain = createChain();
      chain.addEffect('gain', { amount: 0.5 });
      chain.addEffect('gain', { amount: 2.0 });
      const buf = createConstantAudioBuffer({ length: 100, sampleRate: 44100 });
      const result = chain.applyEffects(buf);
      expect(result.getChannelData(0)[0]).toBeCloseTo(1.0, 5);
    });
  });
});
