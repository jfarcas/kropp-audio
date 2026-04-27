import { describe, expect, it } from 'vitest';
import { Clip } from '../clip';
import { createMockAudioBuffer, createSineMockAudioBuffer } from './test-utils';

describe('Clip', () => {
  it('should create a clip from AudioBuffer', () => {
    const buffer = createMockAudioBuffer({ length: 44100, sampleRate: 44100, channels: 1 });
    const clip = new Clip(buffer);
    expect(clip.sampleRate).toBe(44100);
    expect(clip.channels).toBe(1);
    expect(clip.numberOfSamples).toBe(44100);
    expect(clip.getAudioBuffer()).toBe(buffer);
  });

  it('should use provided id', () => {
    const buffer = createMockAudioBuffer({});
    const clip = new Clip(buffer, { id: 'custom-id' });
    expect(clip.id).toBe('custom-id');
  });

  it('should generate id if not provided', () => {
    const buffer = createMockAudioBuffer({});
    const clip = new Clip(buffer);
    expect(clip.id).toBeDefined();
    expect(clip.id.length).toBeGreaterThan(0);
  });

  it('should calculate durationMs', () => {
    const buffer = createMockAudioBuffer({ length: 44100, sampleRate: 44100 });
    const clip = new Clip(buffer);
    expect(clip.durationMs).toBe(1000);
  });

  it('should manage offsetMs', () => {
    const buffer = createMockAudioBuffer({});
    const clip = new Clip(buffer, { offsetMs: 500 });
    expect(clip.getOffsetMs()).toBe(500);
    clip.setOffsetMs(1000);
    expect(clip.getOffsetMs()).toBe(1000);
  });

  it('should default offsetMs to 0', () => {
    const buffer = createMockAudioBuffer({});
    const clip = new Clip(buffer);
    expect(clip.getOffsetMs()).toBe(0);
  });

  it('should extractRegion', () => {
    const buffer = createSineMockAudioBuffer(440, 44100, 44100, 1);
    const clip = new Clip(buffer);
    const extracted = clip.extractRegion(500, 1000);
    expect(extracted.sampleRate).toBe(44100);
    expect(extracted.numberOfChannels).toBe(1);
    const expectedLength = Math.floor(0.5 * 44100);
    expect(extracted.length).toBe(expectedLength);
  });

  it('should throw on invalid extractRegion', () => {
    const buffer = createMockAudioBuffer({ length: 44100 });
    const clip = new Clip(buffer);
    expect(() => clip.extractRegion(1000, 500)).toThrow('Invalid region');
  });

  it('should removeRegion and return two buffers', () => {
    const buffer = createMockAudioBuffer({ length: 44100, fill: 0.5 });
    const clip = new Clip(buffer);
    const result = clip.removeRegion(250, 750);
    expect(result).not.toBeNull();
    const [before, after] = result as [import('../clip').Clip, import('../clip').Clip];
    const beforeExpected = Math.floor(0.25 * 44100);
    const afterExpected = Math.floor(0.25 * 44100);
    expect(before.length).toBe(beforeExpected);
    expect(after.length).toBe(afterExpected);
  });

  it('should return null when removing entire buffer', () => {
    const buffer = createMockAudioBuffer({ length: 100 });
    const clip = new Clip(buffer);
    const result = clip.removeRegion(0, (100 / 44100) * 1000);
    // When both before and after lengths are 0, returns null
    expect(result).toBeNull();
  });

  it('should return null when region is outside buffer', () => {
    const buffer = createMockAudioBuffer({ length: 100, sampleRate: 44100 });
    const clip = new Clip(buffer);
    const result = clip.removeRegion(5000, 6000);
    expect(result).toBeNull();
  });

  it('should concat multiple buffers', () => {
    const buf1 = createMockAudioBuffer({ length: 100, fill: 0.1 });
    const buf2 = createMockAudioBuffer({ length: 200, fill: 0.2 });
    const result = Clip.concat([buf1, buf2], 44100);
    expect(result.length).toBe(300);
    expect(result.numberOfChannels).toBe(1);
    expect(result.getChannelData(0)[0]).toBeCloseTo(0.1);
    expect(result.getChannelData(0)[100]).toBeCloseTo(0.2);
  });

  it('should concat stereo buffers', () => {
    const buf1 = createMockAudioBuffer({ length: 100, channels: 2, fill: 0.5 });
    const buf2 = createMockAudioBuffer({ length: 100, channels: 2, fill: 0.8 });
    const result = Clip.concat([buf1, buf2], 44100);
    expect(result.length).toBe(200);
    expect(result.numberOfChannels).toBe(2);
  });

  it('should throw on empty concat', () => {
    expect(() => Clip.concat([], 44100)).toThrow('Cannot concat zero buffers');
  });
});
