import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Clip } from '../clip';
import { KroppAudioEngine } from '../engine';
import type { Track } from '../track';
import { createConstantAudioBuffer, createRampAudioBuffer } from './browser-test-utils';

const TOLERANCE_MS = 60;

interface Sound {
  playheadMs: number;
  /** Position in the source audio of what is sounding, or 0 in silence. */
  sourceMs: number;
}

describe('KroppAudioEngine playback in a real browser', () => {
  let engine: KroppAudioEngine;
  let output: AnalyserNode;

  beforeEach(() => {
    vi.stubGlobal(
      'AudioContext',
      class extends AudioContext {
        private monitor = this.createAnalyser();

        constructor() {
          super();
          this.monitor.connect(super.destination);
          output = this.monitor;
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

  describe('with several tracks', () => {
    function addConstant(value: number): Track {
      const source = createConstantAudioBuffer({ length: 44100, sampleRate: 44100, value });
      return engine.addTrack(new Clip(source));
    }

    async function playedLevel(): Promise<number> {
      await engine.play();
      const last = (await listen(100)).at(-1);
      return (last?.sourceMs ?? 0) / 1000;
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
