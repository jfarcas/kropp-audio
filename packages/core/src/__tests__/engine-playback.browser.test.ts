import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Clip } from '../clip';
import { KroppAudioEngine } from '../engine';
import type { Track } from '../track';
import { encodeWAV } from '../wav';
import {
  createConstantAudioBuffer,
  createRampAudioBuffer,
  createToneAudioBuffer,
  readMonoFloatWAV,
} from './browser-test-utils';

const TOLERANCE_MS = 60;
const ONE_SECOND = { length: 44100, sampleRate: 44100 };

interface Sound {
  /** Time of the audio context since the listening started. */
  elapsedMs: number;
  playheadMs: number;
  /** Position in the source audio of what is sounding, or 0 in silence. */
  sourceMs: number;
}

describe('KroppAudioEngine playback in a real browser', () => {
  let engine: KroppAudioEngine;
  let output: AnalyserNode;
  let createdContexts: number;
  /** While it is suspended, the audio context reports the state of Safari during a phone call. */
  let isInterrupted: boolean;

  beforeEach(() => {
    createdContexts = 0;
    isInterrupted = false;
    vi.stubGlobal(
      'AudioContext',
      class extends AudioContext {
        private monitor = this.createAnalyser();

        constructor(options?: AudioContextOptions) {
          super(options);
          this.monitor.connect(super.destination);
          output = this.monitor;
          createdContexts++;
        }

        override get destination() {
          return this.monitor as unknown as AudioDestinationNode;
        }

        override get state() {
          return isInterrupted && super.state === 'suspended' ? 'interrupted' : super.state;
        }
      },
    );
    engine = new KroppAudioEngine();
  });

  afterEach(() => {
    engine.destroy();
    vi.unstubAllGlobals();
  });

  /** Adds one second of audio in which each sample tells its position. */
  function addRamp(offsetMs = 0): Track {
    const source = createRampAudioBuffer({ length: 44100, sampleRate: 44100 });
    return engine.addTrack(new Clip(source, { offsetMs }));
  }

  function currentSourceMs(): number {
    const samples = new Float32Array(output.fftSize);
    output.getFloatTimeDomainData(samples);
    return (samples.at(-1) ?? 0) * 1000;
  }

  /**
   * Waits until that much audio is processed, which takes longer when the computer is busy. The
   * time of a context that is not running does not advance, so then only the real time counts.
   */
  async function wait(durationMs: number): Promise<void> {
    const { context } = output;
    const endTime = context.currentTime + durationMs / 1000;
    await new Promise((resolve) => setTimeout(resolve, durationMs));
    while (context.state === 'running' && context.currentTime < endTime) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  /** Records what sounds during the next `durationMs`. */
  async function listen(durationMs: number): Promise<Sound[]> {
    const { context } = output;
    const startTime = context.currentTime;
    const sounds: Sound[] = [];
    const stopListening = engine.on('playback:time', ({ timeMs }) =>
      sounds.push({
        elapsedMs: (context.currentTime - startTime) * 1000,
        playheadMs: timeMs,
        sourceMs: currentSourceMs(),
      }),
    );
    await wait(durationMs);
    stopListening();
    return sounds;
  }

  function expectClose(actual: number, expected: number): void {
    expect(Math.abs(actual - expected), `${actual} should be near ${expected}`).toBeLessThan(
      TOLERANCE_MS,
    );
  }

  /** The first sound can arrive late, so the time that has passed until then is discounted. */
  function expectStartAt([first]: Sound[], expectedMs: number): void {
    expectClose(first.playheadMs - first.elapsedMs, expectedMs);
  }

  it('knows whether it is playing', async () => {
    addRamp();
    expect(engine.isPlaying).toBe(false);
    await engine.play();
    expect(engine.isPlaying).toBe(true);
    engine.pause();
    expect(engine.isPlaying).toBe(false);

    await engine.play();
    engine.stop();
    expect(engine.isPlaying).toBe(false);
  });

  it('starts at the playhead', async () => {
    addRamp();
    engine.getTimeline().playheadMs = 500;

    await engine.play();
    const sounds = await listen(200);

    expectStartAt(sounds, 500);
    const last = sounds[sounds.length - 1];
    expect(last.sourceMs).toBeGreaterThan(550);
    expectClose(last.sourceMs, last.playheadMs);
  });

  it('starts a track with an offset at the part under the playhead', async () => {
    addRamp(1000);
    engine.getTimeline().playheadMs = 1500;

    await engine.play();
    const last = (await listen(200)).at(-1);

    expect(last?.sourceMs).toBeGreaterThan(550);
    expectClose(last?.sourceMs ?? 0, (last?.playheadMs ?? 0) - 1000);
  });

  it('waits only for the time left until a track that starts after the playhead', async () => {
    addRamp(1000);
    engine.getTimeline().playheadMs = 800;

    await engine.play();
    const sounds = await listen(500);

    const beforeTrack = sounds.filter((s) => s.playheadMs < 1000 - TOLERANCE_MS);
    expect(beforeTrack.length).toBeGreaterThan(0);
    expect(beforeTrack.every((s) => s.sourceMs === 0)).toBe(true);
    const last = sounds[sounds.length - 1];
    expect(last.sourceMs).toBeGreaterThan(100);
    expectClose(last.sourceMs, last.playheadMs - 1000);
  });

  it('starts from the beginning when the playhead is at the end', async () => {
    addRamp();
    engine.seek(1000);

    await engine.play();
    const sounds = await listen(100);

    expectStartAt(sounds, 0);
  });

  it('continues where it was paused', async () => {
    addRamp();
    await engine.play();
    await listen(200);

    engine.pause();
    const pausedMs = engine.getTimeline().playheadMs;
    await engine.play();
    const sounds = await listen(100);

    expect(pausedMs).toBeGreaterThan(100);
    expectStartAt(sounds, pausedMs);
  });

  function addConstant(value: number): Track {
    const source = createConstantAudioBuffer({ length: 44100, sampleRate: 44100, value });
    return engine.addTrack(new Clip(source));
  }

  async function levelAfter(durationMs: number): Promise<number> {
    await wait(durationMs);
    return currentSourceMs() / 1000;
  }

  describe('with several tracks', () => {
    async function playedLevel(): Promise<number> {
      await engine.play();
      return levelAfter(100);
    }

    it('plays all of them together', async () => {
      addConstant(0.125);
      addConstant(0.25);

      expect(await playedLevel()).toBeCloseTo(0.375, 3);
    });

    it('plays only the soloed one', async () => {
      addConstant(0.125);
      addConstant(0.25).solo = true;

      expect(await playedLevel()).toBeCloseTo(0.25, 3);
    });

    it('skips the muted one', async () => {
      addConstant(0.125).muted = true;
      addConstant(0.25);

      expect(await playedLevel()).toBeCloseTo(0.25, 3);
    });
  });

  describe('changes during playback', () => {
    it('applies volume', async () => {
      const track = addConstant(0.5);
      await engine.play();
      await listen(50);

      track.volume = 0.5;

      expect(await levelAfter(200)).toBeCloseTo(0.25, 3);
    });

    it('applies pan', async () => {
      const track = addConstant(0.25);
      await engine.play();
      const right = new AnalyserNode(output.context);
      const splitter = new ChannelSplitterNode(output.context, { numberOfOutputs: 2 });
      output.connect(splitter).connect(right, 1);
      await listen(50);

      track.pan = 1;
      await listen(200);

      const samples = new Float32Array(right.fftSize);
      right.getFloatTimeDomainData(samples);
      expect(samples.at(-1)).toBeCloseTo(0.25, 3);
    });

    it('silences and restores a track with mute', async () => {
      const track = addConstant(0.5);
      await engine.play();
      await listen(50);

      track.muted = true;
      expect(await levelAfter(200)).toBeCloseTo(0, 3);

      track.muted = false;
      expect(await levelAfter(200)).toBeCloseTo(0.5, 3);
    });

    it('brings in a track that was muted when playback started', async () => {
      const track = addConstant(0.5);
      track.muted = true;
      await engine.play();
      await listen(50);

      track.muted = false;

      expect(await levelAfter(200)).toBeCloseTo(0.5, 3);
    });

    it('leaves only the soloed track', async () => {
      addConstant(0.125);
      const track = addConstant(0.25);
      await engine.play();
      await listen(50);

      track.solo = true;
      expect(await levelAfter(200)).toBeCloseTo(0.25, 3);

      track.solo = false;
      expect(await levelAfter(200)).toBeCloseTo(0.375, 3);
    });
  });

  describe('changes of the sound during playback', () => {
    const FREQUENCY = 100;
    /** The largest difference between two samples of the tone. */
    const TONE_STEP = (2 * Math.PI * FREQUENCY) / 44100;
    let track: Track;

    beforeEach(async () => {
      const length = 44100 * 5;
      track = engine.addTrack(
        new Clip(createToneAudioBuffer({ length, sampleRate: 44100, frequency: FREQUENCY })),
      );
    });

    /** What has sounded during the last `durationMs`. */
    function getLastSamples(durationMs: number): Float32Array {
      output.fftSize = 32768;
      const samples = new Float32Array(output.fftSize);
      output.getFloatTimeDomainData(samples);
      return samples.subarray(-Math.round((durationMs / 1000) * 44100));
    }

    const getLargestStep = (samples: Float32Array) =>
      samples.reduce((max, v, i) => (i === 0 ? 0 : Math.max(max, Math.abs(v - samples[i - 1]))), 0);

    const getPeak = (samples: Float32Array) =>
      samples.reduce((max, v) => Math.max(max, Math.abs(v)), 0);

    it.each<[string, number | (() => number), () => void]>([
      ['a fade', () => engine.getTimeline().playheadMs / 5000, () => track.setFadeIn(5000)],
      ['a point of volume', 0.25, () => track.addVolumePoint(0, 0.25)],
      ['the interpolation', 0.25, () => track.volumeAutomationPoints.setInterpolation('step')],
      ['an effect', 0.5, () => track.addEffect('gain', { amount: 0.5 })],
      ['the parameters of an effect', 0.5, () => setParams({ amount: 0.5 })],
      ['the parameters of an equalizer', 0.27, () => setParams({ low: -12 })],
      ['the bypass of an effect', 1, () => bypassGain()],
      ['the order of the effects', 0.25, () => moveNormalize()],
    ])('applies %s without clicks', async (name, expected, change) => {
      if (name.includes('interpolation')) {
        track.addVolumePoint(0, 0.25);
        track.addVolumePoint(4500, 1);
      }
      if (name.includes('equalizer')) {
        track.addEffect('eq');
      } else if (/parameters|bypass/.test(name)) {
        track.addEffect('gain', { amount: name.includes('bypass') ? 0.25 : 1 });
      }
      if (name.includes('order')) {
        track.addEffect('gain', { amount: 0.25 });
        track.addEffect('normalize');
      }
      await engine.play();
      await wait(300);

      change();
      await wait(250);

      const samples = getLastSamples(450);
      expect(getPeak(samples.subarray(-2205))).toBeCloseTo(
        typeof expected === 'number' ? expected : expected(),
        1.5,
      );
      expect(getLargestStep(samples)).toBeLessThan(TONE_STEP * 1.5);
    });

    it('applies a change without clicks when the computer is busy for a moment', async () => {
      track.addEffect('gain', { amount: 0.25 });
      await engine.play();
      await wait(300);

      const start = AudioBufferSourceNode.prototype.start;
      const delayedStart = vi
        .spyOn(AudioBufferSourceNode.prototype, 'start')
        .mockImplementationOnce(function (this: AudioBufferSourceNode, ...args) {
          const busyUntil = performance.now() + 35;
          while (performance.now() < busyUntil);
          start.apply(this, args);
        });
      bypassGain();
      await wait(250);
      expect(delayedStart).toHaveBeenCalled();
      delayedStart.mockRestore();

      expect(getLargestStep(getLastSamples(450))).toBeLessThan(TONE_STEP * 1.5);
    });

    const setParams = (params: Record<string, number>) =>
      track.effects.updateEffectParams(track.effects.getAllEffects()[0].id, params);
    const bypassGain = () => track.effects.setBypassed(track.effects.getAllEffects()[0].id, true);
    const moveNormalize = () => track.effects.moveEffect(track.effects.getAllEffects()[1].id, 0);

    it('keeps the level of a compressed track when another one is edited', async () => {
      track.addEffect('compressor', { attack: 0.01, release: 1 });
      const other = engine.addTrack(
        new Clip(createConstantAudioBuffer({ ...ONE_SECOND, value: 0 })),
      );
      await engine.play();
      await wait(400);
      const before = getPeak(getLastSamples(100));

      other.setOffset(500);
      await wait(400);

      expect(before).toBeLessThan(0.2);
      expect(getPeak(getLastSamples(400))).toBeCloseTo(before, 2);
    });

    it.each([
      0, 2000,
    ])('keeps the level of quiet audio when a compressed track starts at %i ms', async (offsetMs) => {
      engine.addTrack(new Clip(createConstantAudioBuffer({ ...ONE_SECOND, value: 0 })));
      track.addEffect('gain', { amount: 0.05 });
      const { id } = track.addEffect('compressor', { release: 1 });
      track.setOffset(offsetMs);
      // A context that has been running for a while does not process silence.
      await engine.play();
      await wait(2000);
      engine.stop();

      await engine.play();
      await wait(offsetMs / 2);
      if (offsetMs > 0) track.effects.updateEffectParams(id, { attack: 0.01, release: 0.9 });
      await vi.waitFor(
        () => expect(engine.getTimeline().playheadMs).toBeGreaterThan(offsetMs + 200),
        { timeout: 5000, interval: 10 },
      );

      const samples = getLastSamples(500);
      const start = samples.findIndex((v, i) => v !== 0 && samples[i - 1] === 0);
      expect(start).toBeGreaterThan(0);
      expect(getPeak(samples.subarray(start, start + 1000))).toBeCloseTo(0.05, 4);
    });

    it('keeps the level of a quiet high tone through a compressor', async () => {
      const amplitude = 0.05;
      const high = createToneAudioBuffer({ ...ONE_SECOND, frequency: 12000, amplitude });
      engine.removeTrack(track.id);
      engine.addTrack(new Clip(high)).addEffect('compressor');

      await engine.play();
      await wait(400);

      expect(getPeak(getLastSamples(100))).toBeCloseTo(amplitude, 4);
    });
  });

  it('keeps long edited tracks in sync', async () => {
    const source = createRampAudioBuffer({ length: 44100 * 120, sampleRate: 44100 });
    const inverted = new AudioBuffer({ length: source.length, sampleRate: 44100 });
    inverted.copyToChannel(
      source.getChannelData(0).map((v) => -v),
      0,
    );
    for (const buffer of [source, inverted, source, inverted]) {
      engine.addTrack(new Clip(buffer).removeRanges([{ startMs: 1000, endMs: 2000 }]));
    }

    await engine.play();
    await listen(200);

    // In sync, each track cancels its inverse.
    expect(Math.abs(await levelAfter(0))).toBeLessThan(1e-6);
  });

  describe('edits during playback', () => {
    it('plays the clip as it is after a cut', async () => {
      const track = addRamp();
      await engine.play();
      await listen(100);

      track.setSelection(200, 700);
      track.cut();
      const ended = new Promise<void>((resolve) => engine.once('playback:ended', () => resolve()));
      const last = (await listen(250)).at(-1);
      await ended;

      expect(last?.playheadMs).toBeGreaterThan(250);
      expect(last?.playheadMs).toBeLessThan(500);
      expectClose(last?.sourceMs ?? 0, (last?.playheadMs ?? 0) + 500);
    });

    it('plays up to the new end after undoing a cut', async () => {
      const track = addRamp();
      track.setSelection(200, 700);
      track.cut();
      await engine.play();
      await listen(100);

      engine.undo();
      const last = (await listen(550)).at(-1);

      expect(last?.playheadMs).toBeGreaterThan(550);
      expectClose(last?.sourceMs ?? 0, last?.playheadMs ?? 0);
    });

    it('silences a removed track without interrupting the others', async () => {
      addConstant(0.25);
      const track = addConstant(0.125);
      await engine.play();
      await listen(100);

      let lowest = 1;
      engine.on('playback:time', () => {
        const samples = new Float32Array(output.fftSize);
        output.getFloatTimeDomainData(samples);
        lowest = Math.min(lowest, ...samples);
      });
      engine.removeTrack(track.id);

      expect(await levelAfter(200)).toBeCloseTo(0.25, 3);
      expect(lowest).toBeCloseTo(0.25, 3);
    });

    it('plays a track added while playing', async () => {
      addConstant(0.25);
      await engine.play();
      await listen(50);

      addConstant(0.125);

      expect(await levelAfter(150)).toBeCloseTo(0.375, 3);
    });

    it('follows a track that is moved', async () => {
      const track = addRamp();
      await engine.play();
      await listen(50);

      track.setOffset(-400);
      const last = (await listen(200)).at(-1);

      expect(last?.sourceMs).toBeGreaterThan(550);
      expectClose(last?.sourceMs ?? 0, (last?.playheadMs ?? 0) + 400);
    });

    it('ends when no audio is left', async () => {
      const track = addRamp();
      let ended = 0;
      engine.on('playback:ended', () => ended++);
      await engine.play();
      await listen(50);

      engine.removeTrack(track.id);
      await listen(100);

      expect(ended).toBe(1);
      expect(engine.getTimeline().playheadMs).toBe(0);
    });

    it('keeps repeating the selection from where it was', async () => {
      const track = addRamp(1000);
      const other = addConstant(0.5);
      track.setSelection(300, 700);
      await engine.playSelection({ loop: true });
      await listen(200);
      const beforeMs = engine.getTimeline().playheadMs;

      engine.removeTrack(other.id);
      const sounds = await listen(500);

      expectStartAt(sounds, beforeMs);
      expect(sounds.every((s) => s.playheadMs >= 1300 && s.playheadMs <= 1700)).toBe(true);
      const last = sounds[sounds.length - 1];
      expectClose(last.sourceMs, last.playheadMs - 1000);
    });
  });

  describe('master volume', () => {
    it('is 1 by default and stays between 0 and 1', () => {
      expect(engine.masterVolume).toBe(1);

      engine.masterVolume = 3;
      expect(engine.masterVolume).toBe(1);

      engine.masterVolume = -1;
      expect(engine.masterVolume).toBe(0);
    });

    it('applies to the playback in progress and to the next one', async () => {
      addConstant(0.5);
      await engine.play();
      await listen(50);

      engine.masterVolume = 0.5;
      expect(await levelAfter(200)).toBeCloseTo(0.25, 3);

      engine.stop();
      await engine.play();
      expect(await levelAfter(100)).toBeCloseTo(0.25, 3);
    });

    it('does not affect the export', async () => {
      addConstant(0.125);
      addConstant(0.25);
      engine.masterVolume = 0;

      const { samples } = await readMonoFloatWAV(await engine.exportWAV({ bitDepth: 32 }));

      expect(samples[1000]).toBeCloseTo(0.375, 5);
    });
  });

  describe('audio context', () => {
    const file = () =>
      new File(
        [encodeWAV(createConstantAudioBuffer({ length: 48000, sampleRate: 48000 }))],
        'constant.wav',
      );

    it('is shared by decoding and playback', async () => {
      await engine.addTrackFromFile(file());
      await engine.play();

      expect(createdContexts).toBe(1);
    });

    it('works at 44100 Hz by default', async () => {
      const track = await engine.addTrackFromFile(file());

      expect(track.getClip()?.sampleRate).toBe(44100);
      expect(output.context.sampleRate).toBe(44100);
    });

    it('works at the sample rate of the engine', async () => {
      engine.destroy();
      engine = new KroppAudioEngine({ sampleRate: 22050 });

      const track = await engine.addTrackFromFile(file());

      expect(track.getClip()?.sampleRate).toBe(22050);
      expect(output.context.sampleRate).toBe(22050);
    });

    it('rejects a sample rate that the browser does not support', () => {
      expect(() => new KroppAudioEngine({ sampleRate: 1 })).toThrow();
    });

    it('is created on first use when it is not created with the engine', async () => {
      engine.destroy();
      createdContexts = 0;
      engine = new KroppAudioEngine({ autoCreateAudioContext: false });
      expect(createdContexts).toBe(0);

      addConstant(0.5);
      await engine.play();

      expect(await levelAfter(100)).toBeCloseTo(0.5, 3);
      expect(createdContexts).toBe(1);
    });
  });

  describe('after an interruption of the audio context', () => {
    async function interrupt(): Promise<void> {
      await (output.context as AudioContext).suspend();
      isInterrupted = true;
      expect(output.context.state).toBe('interrupted');
    }

    it.each([
      ['play', () => engine.play()],
      ['playSelection', () => engine.playSelection()],
      ['playSelection in a loop', () => engine.playSelection({ loop: true })],
    ])('sounds again with %s', async (_, start) => {
      addConstant(0.5).setSelection(0, 800);
      await interrupt();
      const resume = vi.spyOn(output.context as AudioContext, 'resume');

      const started = start();
      // Safari only allows it during the user action.
      expect(resume).toHaveBeenCalledTimes(1);
      await started;

      expect(await levelAfter(150)).toBeCloseTo(0.5, 3);
      expect(engine.getTimeline().playheadMs).toBeGreaterThan(0);
    });

    it('continues with play from where the interruption stopped the sound', async () => {
      addRamp();
      let started = 0;
      engine.on('playback:started', () => started++);
      await engine.play();
      await listen(150);

      await interrupt();
      await listen(50);
      const interruptedMs = engine.getTimeline().playheadMs;
      await listen(500);
      expect(engine.isPlaying).toBe(true);
      expect(engine.getTimeline().playheadMs).toBe(interruptedMs);

      const listening = listen(0);
      await engine.play();
      const sounds = [...(await listening), ...(await listen(300))];

      // It neither starts again nor skips the 500 ms of the interruption.
      expect(sounds.every((s) => s.playheadMs >= interruptedMs)).toBe(true);
      expect(sounds[0].playheadMs).toBeLessThan(interruptedMs + 250);
      const last = sounds[sounds.length - 1];
      expect(last.sourceMs).toBeGreaterThan(interruptedMs + 50);
      expectClose(last.sourceMs, last.playheadMs);
      expect(started).toBe(1);
    });
  });

  it('starts once when play is called twice in a row', async () => {
    addRamp();
    await (output.context as AudioContext).suspend();
    let started = 0;
    engine.on('playback:started', () => started++);

    await Promise.all([engine.play(), engine.play()]);

    expect(started).toBe(1);
  });

  describe('while the audio context is starting', () => {
    let started: number;

    beforeEach(async () => {
      addRamp().setSelection(300, 600);
      await (output.context as AudioContext).suspend();
      started = 0;
      engine.on('playback:started', () => started++);
    });

    for (const start of ['play', 'playSelection'] as const) {
      for (const halt of ['pause', 'stop'] as const) {
        it(`does not start after ${start} and then ${halt}`, async () => {
          const starting = engine[start]();
          engine[halt]();
          await starting;

          expect(engine.isPlaying).toBe(false);
          expect(started).toBe(0);
        });
      }
    }

    it.each(['play', 'playSelection'] as const)('is already playing after %s', async (start) => {
      const starting = engine[start]();
      expect(engine.isPlaying).toBe(true);
      await starting;
      expect(engine.isPlaying).toBe(true);
    });

    it.each(['pause', 'stop'] as const)('is not playing right after %s', async (halt) => {
      const starting = engine.play();
      engine[halt]();
      expect(engine.isPlaying).toBe(false);
      await starting;
    });

    it('is not playing when the tracks are removed before it starts', async () => {
      const starting = engine.play();
      for (const { id } of engine.getAllTracks()) engine.removeTrack(id);
      await starting;

      expect(engine.isPlaying).toBe(false);
    });

    it('does not fail when the engine is destroyed', async () => {
      const starting = engine.play();
      engine.destroy();

      await expect(starting).resolves.toBeUndefined();
    });

    it('is not playing when the audio context cannot start', async () => {
      vi.spyOn(output.context as AudioContext, 'resume').mockRejectedValue(new Error('No device'));

      await expect(engine.play()).rejects.toThrow('No device');

      expect(engine.isPlaying).toBe(false);
    });

    it('keeps the playhead where it is when it is paused', async () => {
      engine.seek(400);

      const starting = engine.play();
      engine.pause();
      await starting;

      expect(engine.getTimeline().playheadMs).toBe(400);
    });

    it('starts once when play is called again after a pause', async () => {
      const paused = engine.play();
      engine.pause();
      await Promise.all([paused, engine.play()]);

      expect(engine.isPlaying).toBe(true);
      expect(started).toBe(1);
    });
  });

  describe('seek', () => {
    it('moves the playhead and reports it while stopped', () => {
      addRamp();
      const times: number[] = [];
      engine.on('playback:time', ({ timeMs }) => times.push(timeMs));

      engine.seek(400);
      engine.seek(5000);
      engine.seek(-10);

      expect(times).toEqual([400, 1000, 0]);
      expect(engine.getTimeline().playheadMs).toBe(0);
    });

    it('jumps to the new position while playing', async () => {
      addRamp();
      let started = 0;
      engine.on('playback:started', () => started++);
      await engine.play();
      await listen(50);

      engine.seek(600);
      const sounds = await listen(200);

      expectStartAt(sounds, 600);
      const last = sounds[sounds.length - 1];
      expect(last.sourceMs).toBeGreaterThan(650);
      expectClose(last.sourceMs, last.playheadMs);
      expect(started).toBe(1);
    });
  });

  describe('playSelection', () => {
    it('plays the selected part of a track with an offset', async () => {
      const track = addRamp(1000);
      track.setSelection(300, 600);
      const ended = new Promise<void>((resolve) => engine.once('playback:ended', () => resolve()));

      await engine.playSelection();
      const sounds = await listen(200);
      await ended;

      expectStartAt(sounds, 1300);
      const last = sounds[sounds.length - 1];
      expect(last.sourceMs).toBeGreaterThan(350);
      expectClose(last.sourceMs, last.playheadMs - 1000);
    });

    it('repeats the selection until it is stopped', async () => {
      const track = addRamp(1000);
      track.setSelection(300, 500);
      let ended = false;
      engine.on('playback:ended', () => {
        ended = true;
      });

      await engine.playSelection({ loop: true });
      const sounds = await listen(700);
      engine.stop();

      const restarts = sounds.filter((s, i) => i > 0 && s.playheadMs < sounds[i - 1].playheadMs);
      expect(restarts.length).toBeGreaterThanOrEqual(2);
      expect(sounds.every((s) => s.playheadMs >= 1300 && s.playheadMs <= 1500)).toBe(true);
      const heard = sounds.slice(-10).map((s) => s.sourceMs);
      expect(Math.min(...heard)).toBeGreaterThan(290);
      expect(Math.max(...heard)).toBeLessThan(510);
      expect(ended).toBe(false);
    });

    describe('in a loop', () => {
      const isInside = ({ playheadMs }: Sound) => playheadMs >= 300 && playheadMs <= 600;

      async function loopSelection(): Promise<Track> {
        const track = addRamp();
        track.setSelection(300, 600);
        await engine.playSelection({ loop: true });
        await listen(100);
        return track;
      }

      it('is paused where it was, and then play goes on to the end of the timeline', async () => {
        await loopSelection();

        engine.pause();
        const pausedMs = engine.getTimeline().playheadMs;
        expect(engine.isPlaying).toBe(false);
        expect(pausedMs).toBeGreaterThan(300);
        const ended = new Promise<void>((resolve) =>
          engine.once('playback:ended', () => resolve()),
        );
        await engine.play();
        const sounds = await listen(400);
        await ended;

        expectStartAt(sounds, pausedMs);
        expect(sounds[sounds.length - 1].playheadMs).toBeGreaterThan(650);
      });

      it('repeats what is there after a cut, and the original audio after undoing it', async () => {
        const track = await loopSelection();

        track.cut();
        await listen(100);
        const cut = await listen(300);
        expect(cut.every(isInside)).toBe(true);
        const heard = cut.filter(({ playheadMs }) => playheadMs > 350 && playheadMs < 550);
        expect(heard.length).toBeGreaterThan(0);
        for (const { playheadMs, sourceMs } of heard) expectClose(sourceMs, playheadMs + 300);

        engine.undo();
        await listen(100);
        const undone = await listen(300);
        expect(undone.every(isInside)).toBe(true);
        const last = undone.filter(({ playheadMs }) => playheadMs > 350 && playheadMs < 550);
        expect(last.length).toBeGreaterThan(0);
        for (const { playheadMs, sourceMs } of last) expectClose(sourceMs, playheadMs);
      });

      it('ends when an edit leaves no audio to repeat', async () => {
        const track = addRamp();
        addRamp(2000);
        track.setSelection(700, 1000);
        let ended = 0;
        engine.on('playback:ended', () => ended++);
        await engine.playSelection({ loop: true });
        await listen(100);

        track.cut();
        await listen(200);

        expect(ended).toBe(1);
        expect(engine.isPlaying).toBe(false);
        expect(engine.getTimeline().playheadMs).toBe(0);
      });

      it('keeps repeating a muted track', async () => {
        const track = await loopSelection();
        track.muted = true;
        engine.addTrack(new Clip(createRampAudioBuffer(ONE_SECOND), { offsetMs: 2000 }));

        await listen(200);

        expect(engine.isPlaying).toBe(true);
      });
    });

    describe('skipping the gaps', () => {
      const isSelected = ({ playheadMs }: Sound) =>
        (playheadMs >= 100 && playheadMs <= 300) || (playheadMs >= 600 && playheadMs <= 800);
      /** Right after a jump, what is heard can still be from before it. */
      const isSettled = ({ playheadMs }: Sound) =>
        (playheadMs > 150 && playheadMs < 300) || (playheadMs > 650 && playheadMs < 800);

      function addSelectedRamp(): Track {
        const track = addRamp();
        track.addSelection(600, 800);
        track.addSelection(100, 200);
        track.addSelection(150, 300);
        return track;
      }

      it('plays only the selected regions, in the order of the timeline', async () => {
        addSelectedRamp();
        const context = output.context;
        let endTime = 0;
        const ended = new Promise<void>((resolve) =>
          engine.once('playback:ended', () => {
            endTime = context.currentTime;
            resolve();
          }),
        );

        await engine.playSelection({ skipGaps: true });
        const startTime = context.currentTime;
        const sounds = await listen(350);
        await ended;

        expectStartAt(sounds, 100);
        expect(sounds.every(isSelected)).toBe(true);
        expect(sounds.some((s) => s.playheadMs > 600)).toBe(true);
        for (const s of sounds.filter(isSettled)) expectClose(s.sourceMs, s.playheadMs);
        expectClose((endTime - startTime) * 1000, 400);
      });

      it('repeats only the selected regions in a loop', async () => {
        addSelectedRamp();

        await engine.playSelection({ skipGaps: true, loop: true });
        const sounds = await listen(1000);

        const restarts = sounds.filter((s, i) => i > 0 && s.playheadMs < sounds[i - 1].playheadMs);
        expect(restarts.length).toBeGreaterThanOrEqual(2);
        expect(sounds.every(isSelected)).toBe(true);
        const settled = sounds.filter(isSettled);
        for (const s of settled.slice(-20)) expectClose(s.sourceMs, s.playheadMs);
      });

      it('goes on from the same place after a change in another track', async () => {
        addSelectedRamp();
        const other = addConstant(0.5);
        await engine.playSelection({ skipGaps: true });
        await listen(50);

        engine.removeTrack(other.id);
        const sounds = await listen(300);

        expect(sounds.every(isSelected)).toBe(true);
        const last = sounds.filter(isSettled).at(-1);
        expect(last?.playheadMs).toBeGreaterThan(650);
        expectClose(last?.sourceMs ?? 0, last?.playheadMs ?? 0);
      });

      it('is paused where it is on the timeline', async () => {
        addSelectedRamp();
        await engine.playSelection({ skipGaps: true });
        await listen(280);

        engine.pause();

        const { playheadMs } = engine.getTimeline();
        expect(playheadMs).toBeGreaterThan(600);
        expect(playheadMs).toBeLessThan(800);
      });

      it('plays a single region as without gaps', async () => {
        const track = addRamp(1000);
        track.setSelection(300, 600);

        await engine.playSelection({ skipGaps: true });
        const sounds = await listen(200);

        expectStartAt(sounds, 1300);
        const last = sounds[sounds.length - 1];
        expectClose(last.sourceMs, last.playheadMs - 1000);
      });

      it('leaves out the regions without audio', async () => {
        const track = addRamp();
        track.addSelection(700, 1000);
        track.addSelection(2000, 3000);

        await engine.playSelection({ skipGaps: true });
        const sounds = await listen(100);

        expectStartAt(sounds, 700);
      });

      it('does nothing when the selection contains no audio', async () => {
        addRamp().setSelection(2000, 3000);

        await engine.playSelection({ skipGaps: true });

        expect(engine.isPlaying).toBe(false);
      });
    });

    it('plays the gaps between the regions by default', async () => {
      const track = addRamp();
      track.addSelection(100, 200);
      track.addSelection(700, 800);

      await engine.playSelection();
      const sounds = await listen(300);

      expect(sounds.some((s) => s.playheadMs > 250 && s.playheadMs < 650)).toBe(true);
    });

    it('plays the selection of the given track', async () => {
      addRamp().setSelection(100, 300);
      const chosen = addRamp();
      chosen.setSelection(600, 900);

      await engine.playSelection({ trackId: chosen.id });
      const sounds = await listen(100);

      expectStartAt(sounds, 600);
    });

    it('does nothing when the given track has no selection', async () => {
      addRamp().setSelection(100, 300);
      const other = addRamp();

      await engine.playSelection({ trackId: other.id });

      expect(engine.isPlaying).toBe(false);
    });

    it('replaces the playback in progress', async () => {
      const track = addRamp();
      track.setSelection(600, 900);
      await engine.play();
      await listen(50);

      await engine.playSelection();
      const last = (await listen(150)).at(-1);

      expect(last?.sourceMs).toBeGreaterThan(600);
      expectClose(last?.sourceMs ?? 0, last?.playheadMs ?? 0);
    });

    it('does nothing when the selection contains no audio', async () => {
      const track = addRamp();
      let started = false;
      engine.on('playback:started', () => {
        started = true;
      });

      track.setSelection(200, 200);
      await engine.playSelection();
      track.setSelection(2000, 3000);
      await engine.playSelection();

      expect(started).toBe(false);
    });
  });
});
