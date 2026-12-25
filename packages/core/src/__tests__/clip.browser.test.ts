import { describe, expect, it } from 'vitest';
import { Clip } from '../clip';
import { createRampAudioBuffer } from './browser-test-utils';

const SAMPLE_RATE = 44100;

describe('Clip in a real browser', () => {
  it('returns the source buffer when there are no cuts', () => {
    const source = createRampAudioBuffer({ length: SAMPLE_RATE, sampleRate: SAMPLE_RATE });

    expect(new Clip(source).getAudioBuffer()).toBe(source);
  });

  it('joins the kept segments of every channel into a real AudioBuffer', () => {
    const source = createRampAudioBuffer({
      length: SAMPLE_RATE,
      sampleRate: SAMPLE_RATE,
      channels: 2,
    });

    const buffer = new Clip(source)
      .removeRanges([
        { startMs: 0, endMs: 100 },
        { startMs: 200, endMs: 900 },
      ])
      .getAudioBuffer();

    expect(buffer).toBeInstanceOf(AudioBuffer);
    expect(buffer.sampleRate).toBe(SAMPLE_RATE);
    expect(buffer.numberOfChannels).toBe(2);
    for (let ch = 0; ch < 2; ch++) {
      const samples = source.getChannelData(ch);
      expect([...buffer.getChannelData(ch)]).toEqual([
        ...samples.subarray(4410, 8820),
        ...samples.subarray(39690),
      ]);
    }
  });
});
