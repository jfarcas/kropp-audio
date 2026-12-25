import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Clip } from '../clip';
import { KroppAudioEngine } from '../engine';
import { encodeWAV } from '../local-processor';
import type { Track } from '../track';
import {
  createConstantAudioBuffer,
  createRampAudioBuffer,
  readMonoFloatWAV,
} from './browser-test-utils';

const TOLERANCE_MS = 60;

interface Sound {
  playheadMs: number;
  /** Position in the source audio of what is sounding, or 0 in silence. */
  sourceMs: number;
}

describe('KroppAudioEngine playback in a real browser', () => {
  let engine: KroppAudioEngine;
  let output: AnalyserNode;
  let createdContexts: number;

  beforeEach(() => {
    createdContexts = 0;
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

  /** Records what sounds during the next `durationMs`. */
  async function listen(durationMs: number): Promise<Sound[]> {
    const sounds: Sound[] = [];
    const stopListening = engine.on('playback:time', ({ timeMs }) =>
      sounds.push({ playheadMs: timeMs, sourceMs: currentSourceMs() }),
    );
    await new Promise((resolve) => setTimeout(resolve, durationMs));
    stopListening();
    return sounds;
  }

  function expectClose(actual: number, expected: number): void {
    expect(Math.abs(actual - expected), `${actual} should be near ${expected}`).toBeLessThan(
      TOLERANCE_MS,
    );
  }

  it('starts at the playhead', async () => {
    addRamp();
    engine.getTimeline().playheadMs = 500;

    await engine.play();
    const sounds = await listen(200);

    expectClose(sounds[0].playheadMs, 500);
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
    const [first] = await listen(100);

    expectClose(first.playheadMs, 0);
  });

  it('continues where it was paused', async () => {
    addRamp();
    await engine.play();
    await listen(200);

    engine.pause();
    const pausedMs = engine.getTimeline().playheadMs;
    await engine.play();
    const [first] = await listen(100);

    expect(pausedMs).toBeGreaterThan(100);
    expectClose(first.playheadMs, pausedMs);
  });

  function addConstant(value: number): Track {
    const source = createConstantAudioBuffer({ length: 44100, sampleRate: 44100, value });
    return engine.addTrack(new Clip(source));
  }

  async function levelAfter(durationMs: number): Promise<number> {
    await new Promise((resolve) => setTimeout(resolve, durationMs));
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
      expect(samples.at(-1)).toBeCloseTo(0.5, 3);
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

  it('starts once when play is called twice in a row', async () => {
    addRamp();
    await (output.context as AudioContext).suspend();
    let started = 0;
    engine.on('playback:started', () => started++);

    await Promise.all([engine.play(), engine.play()]);

    expect(started).toBe(1);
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

      expectClose(sounds[0].playheadMs, 600);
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

      expectClose(sounds[0].playheadMs, 1300);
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
