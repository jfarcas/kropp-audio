import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { KroppAudioEngine } from '../engine';
import { encodeWAV } from '../local-processor';

const SAMPLE_RATE = 44100;
const DURATION_SECONDS = 0.25;
const WAV_HEADER_BYTES = 44;

function createTone(): AudioBuffer {
  const buffer = new AudioBuffer({
    length: SAMPLE_RATE * DURATION_SECONDS,
    sampleRate: SAMPLE_RATE,
    numberOfChannels: 1,
  });
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) {
    samples[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / SAMPLE_RATE);
  }
  return buffer;
}

interface FloatWAV {
  sampleRate: number;
  samples: Float32Array;
}

async function readMonoFloatWAV(blob: Blob): Promise<FloatWAV> {
  const bytes = await blob.arrayBuffer();
  return {
    sampleRate: new DataView(bytes).getUint32(24, true),
    samples: new Float32Array(bytes, WAV_HEADER_BYTES),
  };
}

describe('KroppAudioEngine in a real browser', () => {
  let engine: KroppAudioEngine;
  let tone: AudioBuffer;

  beforeEach(async () => {
    engine = new KroppAudioEngine();
    tone = createTone();
    await engine.addTrackFromFile(new File([encodeWAV(tone)], 'tone.wav'));
  });

  afterEach(() => engine.destroy());

  it('decodes a WAV file into a track', () => {
    const [track] = engine.getAllTracks();

    expect(track.getClip()?.getAudioBuffer()).toBeInstanceOf(AudioBuffer);
    expect(track.durationMs).toBeCloseTo(DURATION_SECONDS * 1000, 0);
  });

  it('plays an unedited track until its end', async () => {
    const times: number[] = [];
    engine.on('playback:time', ({ timeMs }) => times.push(timeMs));
    const ended = new Promise<void>((resolve) => engine.on('playback:ended', () => resolve()));

    await engine.play();
    await ended;

    expect(times.length).toBeGreaterThan(1);
    expect(times.at(-1)).toBeGreaterThanOrEqual(engine.getTimeline().durationMs);
  });

  it('exports an unedited track without altering its samples', async () => {
    const [track] = engine.getAllTracks();
    const source = track.getClip()?.getAudioBuffer();
    if (!source) throw new Error('Track has no clip');

    const exported = await readMonoFloatWAV(await engine.exportWAV({ bitDepth: 32 }));

    expect(exported.sampleRate).toBe(source.sampleRate);
    expect(exported.samples).toEqual(source.getChannelData(0));
    expect(Math.max(...exported.samples)).toBeCloseTo(0.5, 2);
  });
});
