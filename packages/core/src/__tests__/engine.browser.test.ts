import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Clip } from '../clip';
import { KroppAudioEngine } from '../engine';
import { encodeWAV } from '../local-processor';
import {
  createConstantAudioBuffer,
  createRampAudioBuffer,
  readMonoFloatWAV,
} from './browser-test-utils';

const SAMPLE_RATE = 44100;
const DURATION_SECONDS = 0.25;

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

  it('plays a track after cutting it', async () => {
    const [track] = engine.getAllTracks();
    track.setSelection(50, 200);
    track.cut();
    const ended = new Promise<void>((resolve) => engine.on('playback:ended', () => resolve()));

    await engine.play();
    await ended;
  });

  it('plays a track with an active effect', async () => {
    const [track] = engine.getAllTracks();
    track.addEffect('gain', { amount: 0.5 });
    const ended = new Promise<void>((resolve) => engine.on('playback:ended', () => resolve()));

    await engine.play();
    await ended;
  });
});

describe('KroppAudioEngine export in a real browser', () => {
  const RAMP = { length: SAMPLE_RATE, sampleRate: SAMPLE_RATE };
  let engine: KroppAudioEngine;

  beforeEach(() => {
    engine = new KroppAudioEngine();
  });

  afterEach(() => engine.destroy());

  it('exports only the audio kept after a cut', async () => {
    const source = createRampAudioBuffer(RAMP);
    const track = engine.addTrack(new Clip(source));
    track.setSelection(100, 900);
    track.cut();

    const { samples } = await readMonoFloatWAV(await engine.exportWAV({ bitDepth: 32 }));

    const original = source.getChannelData(0);
    expect([...samples]).toEqual([...original.subarray(0, 4410), ...original.subarray(39690)]);
  });

  it('loads, cuts, undoes, redoes, plays and exports', async () => {
    const source = createRampAudioBuffer(RAMP);
    const track = await engine.addTrackFromFile(new File([encodeWAV(source, 32)], 'ramp.wav'));
    const buffer = track.getClip()?.getAudioBuffer();
    if (!buffer) throw new Error('Track has no clip');
    const { sampleRate } = buffer;
    const loaded = buffer.getChannelData(0);
    const exportSamples = async () =>
      (await readMonoFloatWAV(await engine.exportWAV({ bitDepth: 32 }))).samples;
    track.setSelection(100, 900);
    track.cut();

    engine.undo();
    expect(await exportSamples()).toEqual(loaded);

    engine.redo();
    const ended = new Promise<void>((resolve) => engine.once('playback:ended', () => resolve()));
    await engine.play();
    await ended;

    expect([...(await exportSamples())]).toEqual([
      ...loaded.subarray(0, 0.1 * sampleRate),
      ...loaded.subarray(0.9 * sampleRate),
    ]);
  });

  it('exports a region with the samples it covers', async () => {
    const source = createRampAudioBuffer(RAMP);
    engine.addTrack(new Clip(source));

    const { samples } = await readMonoFloatWAV(
      await engine.exportWAV({ bitDepth: 32, region: { startMs: 250, endMs: 750 } }),
    );

    expect(samples).toEqual(source.getChannelData(0).slice(11025, 33075));
  });

  it('rejects a region that contains no audio', async () => {
    engine.addTrack(new Clip(createRampAudioBuffer(RAMP)));

    await expect(engine.exportWAV({ region: { startMs: 5000, endMs: 6000 } })).rejects.toThrow(
      'Export region contains no audio',
    );
  });

  it('mixes tracks after cutting one of them', async () => {
    engine.addTrack(new Clip(createRampAudioBuffer(RAMP)));
    const track = engine.addTrack(new Clip(createRampAudioBuffer(RAMP)));
    track.setSelection(0, 500);
    track.cut();
    let durationMs = 0;
    engine.on('export:complete', ({ duration }) => {
      durationMs = duration;
    });

    await engine.exportWAV();

    expect(durationMs).toBe(1000);
  });

  it('mixes centred mono tracks at their original level', async () => {
    for (let i = 0; i < 2; i++) {
      engine.addTrack(new Clip(createConstantAudioBuffer({ ...RAMP, value: 0.25 })));
    }

    const { samples } = await readMonoFloatWAV(await engine.exportWAV({ bitDepth: 32 }));

    expect(samples[1000]).toBeCloseTo(0.5, 5);
  });

  it('skips a track that was cut completely', async () => {
    const source = createRampAudioBuffer(RAMP);
    const emptied = engine.addTrack(new Clip(createRampAudioBuffer(RAMP)));
    engine.addTrack(new Clip(source));
    emptied.setSelection(0, 1000);
    emptied.cut();
    const ended = new Promise<void>((resolve) => engine.on('playback:ended', () => resolve()));

    const { samples } = await readMonoFloatWAV(await engine.exportWAV({ bitDepth: 32 }));
    await engine.play();
    await ended;

    expect(samples).toEqual(source.getChannelData(0));
  });

  it('has nothing to play or export when its only track was cut completely', async () => {
    const track = engine.addTrack(new Clip(createRampAudioBuffer(RAMP)));
    track.setSelection(0, 1000);
    track.cut();
    let started = false;
    engine.on('playback:started', () => {
      started = true;
    });

    await engine.play();

    expect(started).toBe(false);
    await expect(engine.exportWAV()).rejects.toThrow('No audible tracks to export');
  });
});
