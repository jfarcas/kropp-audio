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

  describe('what is not available', () => {
    it.each<[string, (track: Track) => unknown]>([
      ['pan', (track) => (track.pan = 0.5)],
      ['effects', (track) => track.addEffect('eq')],
      ['volume automation', (track) => track.addVolumePoint(0, 0.5)],
      ['pan automation', (track) => track.addPanPoint(0, 0.5)],
      ['moving the track', (track) => track.setOffset(1000)],
      ['cut', (track) => track.cut()],
      ['trim', (track) => track.trim()],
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

    it('rejects skipGaps', async () => {
      const track = await addMedia();
      track.setSelection(0, 1000);
      track.addSelection(2000, 3000);

      await expect(engine.playSelection({ skipGaps: true })).rejects.toThrow(NotDecodedError);
      expect(engine.isPlaying).toBe(false);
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
