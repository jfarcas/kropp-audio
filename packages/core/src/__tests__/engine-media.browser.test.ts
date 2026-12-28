import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from 'vitest/browser';
import { Clip } from '../clip';
import { KroppAudioEngine } from '../engine';
import type { MediaAudioSource } from '../media-audio';
import { NotDecodedError } from '../media-audio';
import { PeakProvider } from '../peak-provider';
import type { Track } from '../track';
import type { TrackOptions } from '../types';
import { encodeWAV } from '../wav';
import { createConstantAudioBuffer, createRampAudioBuffer } from './browser-test-utils';

const SAMPLE_RATE = 44100;
const DURATION_MS = 4000;
const LENGTH = (DURATION_MS / 1000) * SAMPLE_RATE;
/** What sounds is read some time after the playhead. */
const TOLERANCE_MS = 150;

const ramp = createRampAudioBuffer({ length: LENGTH, sampleRate: SAMPLE_RATE });
const constant = createConstantAudioBuffer({ length: LENGTH, sampleRate: SAMPLE_RATE, value: 0.4 });

/**
 * In WebKit for Linux, an element connected to the audio graph does not start from 0, and the
 * position it gives is 1 s ahead of what is heard. It is not known whether Safari does the same.
 */
const describePlayback = describe.skipIf(server.browser === 'webkit');

describe('KroppAudioEngine.addTrackFromMedia', () => {
  let engine: KroppAudioEngine;
  let output: AnalyserNode;
  let urls: string[];

  beforeEach(() => {
    urls = [];
    vi.stubGlobal(
      'AudioContext',
      class extends AudioContext {
        private monitor = this.createAnalyser();

        constructor(options?: AudioContextOptions) {
          super(options);
          this.monitor.connect(super.destination);
          output = this.monitor;
        }

        override get destination() {
          return this.monitor as unknown as AudioDestinationNode;
        }
      },
    );
    engine = new KroppAudioEngine({ sampleRate: SAMPLE_RATE });
  });

  afterEach(() => {
    engine.destroy();
    for (const url of urls) URL.revokeObjectURL(url);
    vi.unstubAllGlobals();
  });

  function createSource(buffer = ramp): MediaAudioSource {
    const url = URL.createObjectURL(encodeWAV(buffer));
    urls.push(url);
    return { url, peaks: new PeakProvider().computePeaks(buffer) };
  }

  function addMedia(buffer?: AudioBuffer, options?: TrackOptions): Promise<Track> {
    return engine.addTrackFromMedia(createSource(buffer), options);
  }

  function getElement(track: Track): HTMLAudioElement {
    const element = track.getClip()?.media?.element;
    if (!element) throw new Error('The track has no media element');
    return element;
  }

  function currentLevel(): number {
    const samples = new Float32Array(output.fftSize);
    output.getFloatTimeDomainData(samples);
    return samples.at(-1) ?? 0;
  }

  const playheadMs = () => engine.getTimeline().playheadMs;

  /** Each sample of the ramp tells its position in the audio. */
  function expectSoundAtPlayhead(): void {
    const sourceMs = currentLevel() * DURATION_MS;
    expect(Math.abs(sourceMs - playheadMs())).toBeLessThan(TOLERANCE_MS);
  }

  const waitFor = (check: () => void) => vi.waitFor(check, { timeout: 5000, interval: 10 });

  async function waitForPlayhead(timeMs: number): Promise<void> {
    await waitFor(() => expect(playheadMs()).toBeGreaterThan(timeMs));
  }

  describe('loading', () => {
    it('adds a track with the duration of the peaks, without decoding the audio', async () => {
      const decode = vi.spyOn(BaseAudioContext.prototype, 'decodeAudioData');
      const added = vi.fn();
      engine.on('track:added', added);

      const track = await addMedia(ramp, { name: 'Long' });

      expect(track.name).toBe('Long');
      expect(track.durationMs).toBe(DURATION_MS);
      expect(engine.getTimeline().durationMs).toBe(DURATION_MS);
      expect(added.mock.calls).toEqual([[{ track, index: 0 }]]);
      expect(decode).not.toHaveBeenCalled();
      decode.mockRestore();
    });

    it('is a single undo step', async () => {
      const track = await addMedia();

      engine.undo();
      expect(engine.getAllTracks()).toEqual([]);
      engine.redo();
      expect(engine.getAllTracks()).toEqual([track]);
    });

    it('adds nothing when the browser cannot load the audio', async () => {
      const url = URL.createObjectURL(new Blob(['not audio']));
      urls.push(url);
      const { peaks } = createSource();

      await expect(engine.addTrackFromMedia({ url, peaks })).rejects.toThrow('CORS');

      expect(engine.getAllTracks()).toEqual([]);
      expect(engine.canUndo()).toBe(false);
    });
  });

  describePlayback('playback', () => {
    it('sounds from the playhead', async () => {
      await addMedia();
      engine.seek(2000);

      await engine.play();
      await waitForPlayhead(2300);

      expectSoundAtPlayhead();
      expect(playheadMs()).toBeLessThan(3000);
    });

    it('seeks while it plays, forwards and backwards', async () => {
      await addMedia();
      await engine.play();
      await waitForPlayhead(100);

      engine.seek(3000);
      expect(playheadMs()).toBe(3000);
      await waitForPlayhead(3300);
      expectSoundAtPlayhead();

      engine.seek(1000);
      await waitForPlayhead(1300);
      expectSoundAtPlayhead();
      expect(playheadMs()).toBeLessThan(2000);
    });

    it('continues where it was paused', async () => {
      const track = await addMedia();
      await engine.play();
      await waitForPlayhead(500);

      engine.pause();
      const pausedMs = playheadMs();
      expect(getElement(track).paused).toBe(true);

      await engine.play();
      expect(playheadMs()).toBe(pausedMs);
      await waitForPlayhead(pausedMs + 200);
      expectSoundAtPlayhead();
    });

    it('stops and goes back to the start when it reaches the end', async () => {
      const ended = vi.fn();
      engine.on('playback:ended', ended);
      await addMedia();
      engine.seek(3800);

      await engine.play();
      await waitFor(() => expect(ended).toHaveBeenCalledOnce());

      expect(engine.isPlaying).toBe(false);
      expect(playheadMs()).toBe(0);
    });

    it('ends when the audio is shorter than its peaks say', async () => {
      const ended = vi.fn();
      engine.on('playback:ended', ended);
      const { url, peaks } = createSource();
      await engine.addTrackFromMedia({ url, peaks: { ...peaks, durationMs: DURATION_MS + 500 } });
      engine.seek(3800);

      await engine.play();

      await waitFor(() => expect(ended).toHaveBeenCalledOnce());
    });

    it('ends without playing when it starts after the end of the audio', async () => {
      const positions: number[] = [];
      const ended = vi.fn();
      engine.on('playback:ended', ended);
      const { url, peaks } = createSource();
      await engine.addTrackFromMedia({ url, peaks: { ...peaks, durationMs: DURATION_MS + 500 } });
      engine.seek(DURATION_MS + 200);
      engine.on('playback:time', ({ timeMs }) => positions.push(timeMs));

      await engine.play();
      await waitFor(() => expect(ended).toHaveBeenCalledOnce());

      expect(positions).toEqual([DURATION_MS + 200]);
    });

    it('plays only the selection', async () => {
      const positions: number[] = [];
      const ended = vi.fn();
      engine.on('playback:time', ({ timeMs }) => positions.push(timeMs));
      engine.on('playback:ended', ended);
      const track = await addMedia();
      track.setSelection(1000, 1400);

      await engine.playSelection();
      await waitFor(() => expect(ended).toHaveBeenCalledOnce());

      expect(Math.min(...positions)).toBeGreaterThanOrEqual(1000);
      expect(Math.max(...positions)).toBeLessThan(1400 + TOLERANCE_MS);
    });

    it.each([
      ['in the middle of the audio', 1000, 1300],
      ['at the end of the audio', 3700, DURATION_MS],
    ])('repeats a selection %s', async (_, startMs, endMs) => {
      const positions: number[] = [];
      engine.on('playback:time', ({ timeMs }) => positions.push(timeMs));
      const track = await addMedia();
      track.setSelection(startMs, endMs);
      const countRestarts = () => positions.filter((ms, i) => ms < (positions[i - 1] ?? 0)).length;

      await engine.playSelection({ loop: true });
      await waitFor(() => expect(countRestarts()).toBeGreaterThanOrEqual(2));

      expect(engine.isPlaying).toBe(true);
      expect(Math.min(...positions)).toBeGreaterThanOrEqual(startMs);
    });

    it('stops when the track is removed', async () => {
      const ended = vi.fn();
      engine.on('playback:ended', ended);
      const track = await addMedia();
      await engine.play();
      await waitForPlayhead(100);

      engine.removeTrack(track.id);
      engine.addTrack(new Clip(ramp));

      await waitFor(() => expect(ended).toHaveBeenCalledOnce());
      expect(getElement(track).paused).toBe(true);
    });

    it('releases the audio when the engine is destroyed', async () => {
      const element = getElement(await addMedia());
      await engine.play();

      engine.destroy();

      expect(element.paused).toBe(true);
      expect(element.hasAttribute('src')).toBe(false);
    });
  });

  describePlayback('level', () => {
    const waitForLevel = (level: number) =>
      waitFor(() => expect(currentLevel()).toBeCloseTo(level, 2));

    it('follows the volume, the mute and the master volume while it plays', async () => {
      const track = await addMedia(constant, { volume: 0.5 });
      await engine.play();
      await waitForLevel(0.2);

      track.volume = 2;
      await waitForLevel(0.8);
      track.muted = true;
      await waitForLevel(0);
      track.muted = false;
      engine.masterVolume = 0.5;
      await waitForLevel(0.4);
    });

    it('follows the fades', async () => {
      const track = await addMedia(constant);
      track.setFadeIn(DURATION_MS);
      engine.seek(2000);

      await engine.play();
      await waitForPlayhead(2300);

      const expected = (0.4 * playheadMs()) / DURATION_MS;
      expect(Math.abs(currentLevel() - expected)).toBeLessThan(0.02);
    });

    it('follows the fades of the selections', async () => {
      const track = await addMedia(constant);
      track.setSelection(1000, 3000);
      track.fadeSelections('out');
      engine.seek(2000);

      await engine.play();
      await waitForPlayhead(2300);
      const expected = (0.4 * (3000 - playheadMs())) / 2000;
      expect(Math.abs(currentLevel() - expected)).toBeLessThan(0.04);

      await waitForPlayhead(3200);
      expect(currentLevel()).toBeCloseTo(0.4, 2);
    });
  });

  describePlayback('failures during playback', () => {
    it('pauses and tells when the browser does not let it start', async () => {
      const failed = vi.fn();
      engine.on('playback:error', failed);
      const error = new DOMException('Blocked', 'NotAllowedError');
      const track = await addMedia();
      vi.spyOn(getElement(track), 'play').mockRejectedValue(error);

      await engine.play();

      await waitFor(() => expect(failed).toHaveBeenCalledOnce());
      expect(failed).toHaveBeenCalledWith({ error });
      expect(engine.isPlaying).toBe(false);
    });

    it('keeps the position when the audio stops arriving', async () => {
      const failed = vi.fn();
      engine.on('playback:error', failed);
      const track = await addMedia();
      await engine.play();
      await waitForPlayhead(300);

      getElement(track).dispatchEvent(new Event('error'));

      expect(failed).toHaveBeenCalledOnce();
      expect(engine.isPlaying).toBe(false);
      expect(playheadMs()).toBeGreaterThanOrEqual(300);
    });

    it('does not report a pause or a seek as a failure', async () => {
      const failed = vi.fn();
      engine.on('playback:error', failed);
      await addMedia();

      await engine.play();
      engine.pause();
      await engine.play();
      engine.seek(1000);
      engine.seek(2000);
      await waitForPlayhead(2200);

      expect(failed).not.toHaveBeenCalled();
    });
  });

  describe('edits', () => {
    type Step = (engine: KroppAudioEngine, track: Track) => unknown;
    const cut =
      (startMs: number, endMs: number): Step =>
      (_, track) => {
        track.setSelection(startMs, endMs);
        track.cut();
      };
    const undo: Step = (engine) => engine.undo();
    const redo: Step = (engine) => engine.redo();
    const steps: Step[] = [
      cut(500, 1000),
      // Around the previous cut, so it removes audio from both sides of it.
      cut(400, 700),
      (engine, track) => {
        track.setSelection(0, 100);
        track.addSelection(1000, 1234.5);
        engine.cutSelections();
      },
      (_, track) => track.setFadeIn(300, 'exponential'),
      (_, track) => {
        track.setSelection(200, 900);
        track.addSelection(1500, 2000);
        track.trim();
      },
      undo,
      undo,
      undo,
      redo,
      cut(0, 50),
      undo,
      undo,
      undo,
      undo,
    ];

    it('describes them as those of a decoded track', async () => {
      const decodedEngine = new KroppAudioEngine({ sampleRate: SAMPLE_RATE });
      const decoded = decodedEngine.addTrack(new Clip(ramp));
      const track = await addMedia();

      const edits = steps.map((step) => {
        step(decodedEngine, decoded);
        step(engine, track);
        expect(track.getEdit()).toEqual(decoded.getEdit());
        expect(engine.getTimeline().durationMs).toBe(decodedEngine.getTimeline().durationMs);
        return track.getEdit();
      });

      expect(edits[1].segments).toEqual([
        { startMs: 0, endMs: 400 },
        { startMs: 1200, endMs: DURATION_MS },
      ]);
      expect(edits.at(-1)?.segments).toEqual([{ startMs: 0, endMs: DURATION_MS }]);
      decodedEngine.destroy();
    });
  });

  describePlayback('playback of a cut track', () => {
    const REMOVED_LEVEL = 0.8;
    const KEPT_LEVEL = 0.1;
    /** The time after a jump in which what is heard can still be from before it. */
    const SETTLING_MS = 100;

    /** Loud only in the part from 1000 to 2000 ms. */
    function createLoudPart(): AudioBuffer {
      const buffer = createConstantAudioBuffer({
        length: LENGTH,
        sampleRate: SAMPLE_RATE,
        value: KEPT_LEVEL,
      });
      buffer.getChannelData(0).fill(REMOVED_LEVEL, SAMPLE_RATE, 2 * SAMPLE_RATE);
      return buffer;
    }

    function cut(track: Track, startMs: number, endMs: number): void {
      track.setSelection(startMs, endMs);
      track.cut();
    }

    function expectSourceAtPlayhead(toSourceMs: (timeMs: number) => number): void {
      const sourceMs = currentLevel() * DURATION_MS;
      expect(Math.abs(sourceMs - toSourceMs(playheadMs()))).toBeLessThan(TOLERANCE_MS);
    }

    /** What has been heard in the last 700 ms. */
    function getRecentSamples(): Float32Array {
      const samples = new Float32Array(output.fftSize);
      output.getFloatTimeDomainData(samples);
      return samples;
    }

    it('jumps over the removed audio without moving the playhead', async () => {
      const positions: number[] = [];
      engine.on('playback:time', ({ timeMs }) => positions.push(timeMs));
      const track = await addMedia();
      cut(track, 1000, 2500);
      engine.seek(700);

      await engine.play();
      await waitForPlayhead(850);
      expectSourceAtPlayhead((ms) => ms);
      await waitForPlayhead(1000 + SETTLING_MS);

      expectSourceAtPlayhead((ms) => ms + 1500);
      const steps = positions.slice(1).map((ms, i) => ms - positions[i]);
      expect(Math.min(...steps)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...steps.slice(1))).toBeLessThan(TOLERANCE_MS);
    });

    it('does not let the removed audio be heard, and leaves only a short gap', async () => {
      const track = await addMedia(createLoudPart());
      output.fftSize = 32768;
      cut(track, 1000, 2000);
      engine.seek(500);

      await engine.play();
      await waitForPlayhead(1400);

      const samples = getRecentSamples();
      expect(Math.max(...samples)).toBeLessThan(KEPT_LEVEL * 1.1);
      const silentMs = (samples.filter((v) => v < KEPT_LEVEL / 2).length / SAMPLE_RATE) * 1000;
      expect(silentMs).toBeLessThan(200);
    });

    it('does not let the removed audio be heard when the position was read late', async () => {
      const track = await addMedia(createLoudPart());
      output.fftSize = 32768;
      cut(track, 1000, 2000);
      engine.seek(200);
      const element = getElement(track);
      const position = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime');
      if (!position?.get || !position.set) throw new Error('The position cannot be replaced');
      const { get, set } = position;
      let delaySeconds = 0.1;
      Object.defineProperty(element, 'currentTime', {
        get: () => get.call(element) - (element.seeking ? 0 : delaySeconds),
        set: (seconds) => set.call(element, seconds),
      });

      await engine.play();
      await waitForPlayhead(720);
      delaySeconds = 0;
      await waitForPlayhead(1300);

      expect(Math.max(...getRecentSamples())).toBeLessThan(KEPT_LEVEL * 1.1);
    });

    it('plays all that is kept when the audio stops for a moment just before a cut', async () => {
      const track = await addMedia(createLoudPart());
      output.fftSize = 32768;
      cut(track, 1000, 2000);
      engine.seek(300);
      const element = getElement(track);

      await engine.play();
      await waitForPlayhead(700);
      element.pause();
      await new Promise((resolve) => setTimeout(resolve, 200));
      await element.play();
      await waitForPlayhead(999);

      const silentSamples = getRecentSamples().filter((v) => v < KEPT_LEVEL / 2).length;
      expect((silentSamples / SAMPLE_RATE) * 1000).toBeLessThan(300);
    });

    it('does not let the audio after the last part be heard', async () => {
      const ended = vi.fn();
      engine.on('playback:ended', ended);
      const track = await addMedia(createLoudPart());
      output.fftSize = 32768;
      track.setSelection(0, 1000);
      track.trim();
      engine.seek(600);

      await engine.play();
      await waitFor(() => expect(ended).toHaveBeenCalledOnce());

      expect(Math.max(...getRecentSamples())).toBeLessThan(KEPT_LEVEL * 1.1);
    });

    it('stays at the same time of the timeline when a cut or an undo changes the audio', async () => {
      const track = await addMedia();
      engine.seek(1000);
      await engine.play();
      await waitForPlayhead(1100);

      cut(track, 0, 1000);
      const cutAtMs = playheadMs();
      await waitForPlayhead(cutAtMs + SETTLING_MS);
      expectSourceAtPlayhead((ms) => ms + 1000);
      expect(playheadMs()).toBeLessThan(cutAtMs + 600);

      engine.undo();
      const undoneAtMs = playheadMs();
      await waitForPlayhead(undoneAtMs + SETTLING_MS);
      expectSourceAtPlayhead((ms) => ms);
      expect(playheadMs()).toBeLessThan(undoneAtMs + 600);
    });

    it('is not interrupted by a cut further on', async () => {
      const seeking = vi.fn();
      const track = await addMedia();
      await engine.play();
      await waitForPlayhead(200);
      getElement(track).addEventListener('seeking', seeking);

      cut(track, 3000, 3500);
      await waitForPlayhead(400);

      expect(seeking).not.toHaveBeenCalled();
      expectSoundAtPlayhead();
    });

    it('goes on without a gap when the next cut is undone just before it', async () => {
      const track = await addMedia(constant);
      output.fftSize = 32768;
      cut(track, 1000, 2000);
      engine.seek(200);
      await engine.play();
      await waitForPlayhead(850);

      engine.undo();
      await waitForPlayhead(1250);

      const silent = getRecentSamples().filter((v) => v < 0.2);
      expect(silent.length).toBe(0);
    });

    it('plays the audio that an undo brings back at the end', async () => {
      const track = await addMedia();
      cut(track, 1000, DURATION_MS);
      engine.seek(700);
      await engine.play();
      await waitForPlayhead(800);

      engine.undo();
      await waitForPlayhead(1200);

      expectSoundAtPlayhead();
    });

    it.each([
      ['everything', 0],
      ['from before the playhead to the end', 500],
    ])('ends when a cut removes %s', async (_, startMs) => {
      const ended = vi.fn();
      engine.on('playback:ended', ended);
      const track = await addMedia();
      engine.seek(1000);
      await engine.play();
      await waitForPlayhead(1100);

      cut(track, startMs, DURATION_MS);

      await waitFor(() => expect(ended).toHaveBeenCalledOnce());
      expect(getElement(track).paused).toBe(true);
    });

    it('follows the fades in the time of the cut track', async () => {
      const track = await addMedia(constant);
      cut(track, 0, 2000);
      track.setFadeIn(2000);
      engine.seek(1000);

      await engine.play();
      await waitForPlayhead(1300);

      const expected = (0.4 * playheadMs()) / 2000;
      expect(Math.abs(currentLevel() - expected)).toBeLessThan(0.04);
    });

    describe('skipping the gaps', () => {
      const isSelected = (ms: number) => (ms >= 500 && ms <= 900) || (ms >= 2500 && ms <= 2900);

      async function addSelected(): Promise<number[]> {
        const positions: number[] = [];
        const track = await addMedia();
        track.addSelection(2500, 2900);
        track.addSelection(500, 900);
        engine.on('playback:time', ({ timeMs }) => positions.push(timeMs));
        return positions;
      }

      it('plays only the selected regions', async () => {
        const ended = vi.fn();
        engine.on('playback:ended', ended);
        const positions = await addSelected();

        await engine.playSelection({ skipGaps: true });
        await waitForPlayhead(2500 + SETTLING_MS);
        expectSoundAtPlayhead();
        await waitFor(() => expect(ended).toHaveBeenCalledOnce());

        expect(positions.every(isSelected)).toBe(true);
      });

      it('repeats only the selected regions in a loop', async () => {
        const positions = await addSelected();
        const countRestarts = () =>
          positions.filter((ms, i) => ms < (positions[i - 1] ?? 0)).length;

        await engine.playSelection({ skipGaps: true, loop: true });
        await waitFor(() => expect(countRestarts()).toBeGreaterThanOrEqual(2));

        expect(positions.every(isSelected)).toBe(true);
      });

      it('also jumps over a cut inside a region', async () => {
        const track = await addMedia();
        cut(track, 1000, 2000);
        track.addSelection(100, 300);
        track.addSelection(800, 1300);

        await engine.playSelection({ skipGaps: true });
        await waitForPlayhead(800 + SETTLING_MS);
        expectSourceAtPlayhead((ms) => ms);
        await waitForPlayhead(1000 + SETTLING_MS);
        expectSourceAtPlayhead((ms) => ms + 1000);
      });
    });
  });

  describe('what is not available', () => {
    it.each<[string, (track: Track) => unknown]>([
      ['pan', (track) => (track.pan = 0.5)],
      ['effects', (track) => track.addEffect('eq')],
      ['volume automation', (track) => track.addVolumePoint(0, 0.5)],
      ['pan automation', (track) => track.addPanPoint(0, 0.5)],
      ['moving the track', (track) => track.setOffset(1000)],
    ])('rejects %s and leaves no undo step', async (_, change) => {
      const track = await addMedia();
      track.setSelection(1000, 2000);

      expect(() => change(track)).toThrow(NotDecodedError);

      expect(track.durationMs).toBe(DURATION_MS);
      expect(track.getEdit().segments).toEqual([{ startMs: 0, endMs: DURATION_MS }]);
      engine.undo();
      expect(engine.getAllTracks()).toEqual([]);
    });

    it('rejects a pan when adding the track', async () => {
      await expect(addMedia(ramp, { pan: 0.5 })).rejects.toThrow(NotDecodedError);
    });

    it('rejects exportWAV', async () => {
      const track = await addMedia();

      await expect(engine.exportWAV()).rejects.toThrow(NotDecodedError);
      await expect(engine.exportWAV({ trackId: track.id })).rejects.toThrow(NotDecodedError);
    });

    it('rejects any other track next to it', async () => {
      const message = 'only track';
      const track = await addMedia();

      expect(() => engine.addTrack(new Clip(ramp))).toThrow(message);
      await expect(addMedia()).rejects.toThrow(message);
      engine.seek(1000);
      expect(() => engine.splitAtPlayhead(track.id)).toThrow(message);
      expect(engine.getAllTracks()).toEqual([track]);

      engine.removeTrack(track.id);
      engine.addTrack(new Clip(ramp));
      await expect(addMedia()).rejects.toThrow(message);
    });
  });
});
