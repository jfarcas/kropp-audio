import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { server } from 'vitest/browser';
import { Clip } from '../clip';
import { KroppAudioEngine } from '../engine';
import type { ExportOptions, TrackOptions } from '../types';
import {
  createConstantAudioBuffer,
  createRampAudioBuffer,
  createToneAudioBuffer,
  readMonoFloatWAV,
  readNumberOfChannels,
  readStereoFloatWAV,
} from './browser-test-utils';

const SAMPLE_RATE = 44100;
const ONE_SECOND = { length: SAMPLE_RATE, sampleRate: SAMPLE_RATE };

describe('KroppAudioEngine.exportWAV', () => {
  let engine: KroppAudioEngine;

  beforeEach(() => {
    engine = new KroppAudioEngine();
  });

  afterEach(() => engine.destroy());

  const addConstant = (value: number, options?: TrackOptions) =>
    engine.addTrack(new Clip(createConstantAudioBuffer({ ...ONE_SECOND, value })), options);

  const exportFloat = (options?: ExportOptions) => engine.exportWAV({ bitDepth: 32, ...options });

  const exportMono = async (options?: ExportOptions) =>
    (await readMonoFloatWAV(await exportFloat(options))).samples;

  it('emits its events and returns the same WAV they carry', async () => {
    addConstant(0.5);
    const events: string[] = [];
    let completed: Blob | undefined;
    engine.on('export:start', () => events.push('start'));
    engine.on('export:complete', ({ blob }) => {
      events.push('complete');
      completed = blob;
    });

    const blob = await engine.exportWAV();

    expect(events).toEqual(['start', 'complete']);
    expect(blob).toBe(completed);
    expect(blob.type).toBe('audio/wav');
    expect(blob.size).toBe(44 + SAMPLE_RATE * 2);
  });

  describe('with a single track', () => {
    it('applies its volume', async () => {
      addConstant(0.5, { volume: 0.5 });

      expect((await exportMono())[1000]).toBeCloseTo(0.25, 5);
    });

    it('applies its pan', async () => {
      addConstant(0.5, { pan: 1 });

      const [left, right] = await readStereoFloatWAV(await exportFloat());

      expect(left[1000]).toBeCloseTo(0, 5);
      expect(right[1000]).toBeCloseTo(0.5, 5);
    });

    it('starts with silence up to its offset', async () => {
      addConstant(0.5).setOffset(500);

      const samples = await exportMono();

      expect(samples.length).toBe(SAMPLE_RATE * 1.5);
      expect(samples[22049]).toBe(0);
      expect(samples[22050]).toBeCloseTo(0.5, 5);
    });

    it('keeps a stereo track unaltered', async () => {
      const source = createRampAudioBuffer({ ...ONE_SECOND, channels: 2 });
      engine.addTrack(new Clip(source));

      const [left, right] = await readStereoFloatWAV(await exportFloat());

      expect(left).toEqual(source.getChannelData(0));
      expect(right).toEqual(source.getChannelData(1));
    });
  });

  describe('number of channels', () => {
    it('is one when all the tracks are mono and centred', async () => {
      addConstant(0.25);
      addConstant(0.25);

      const blob = await exportFloat();

      expect(await readNumberOfChannels(blob)).toBe(1);
      expect((await readMonoFloatWAV(blob)).samples[1000]).toBeCloseTo(0.5, 5);
    });

    it('is two when a track is panned', async () => {
      addConstant(0.25);
      addConstant(0.25, { pan: -0.5 });

      expect(await readNumberOfChannels(await exportFloat())).toBe(2);
    });
  });

  describe('trackId', () => {
    it('exports only that track', async () => {
      addConstant(0.5);
      const { id } = addConstant(0.25);

      expect((await exportMono({ trackId: id }))[1000]).toBeCloseTo(0.25, 5);
    });

    it('exports the track even if it is muted or another one is solo', async () => {
      addConstant(0.5, { solo: true });
      const { id } = addConstant(0.25, { muted: true });

      expect((await exportMono({ trackId: id }))[1000]).toBeCloseTo(0.25, 5);
    });

    it('ends where the track ends', async () => {
      addConstant(0.5).setOffset(3000);
      const { id } = addConstant(0.25);

      expect((await exportMono({ trackId: id })).length).toBe(SAMPLE_RATE);
    });

    it('rejects a track that does not exist', async () => {
      addConstant(0.5);

      await expect(exportFloat({ trackId: 'missing' })).rejects.toThrow('Track not found: missing');
    });

    it('rejects a track without audio', async () => {
      addConstant(0.5);
      const track = addConstant(0.25);
      track.setSelection(0, 1000);
      track.cut();

      await expect(exportFloat({ trackId: track.id })).rejects.toThrow('Track has no audio');
    });
  });

  describe('region', () => {
    it('is in timeline time', async () => {
      const source = createRampAudioBuffer(ONE_SECOND);
      engine.addTrack(new Clip(source)).setOffset(1000);

      const samples = await exportMono({ region: { startMs: 1250, endMs: 1750 } });

      expect(samples).toEqual(source.getChannelData(0).slice(11025, 33075));
    });

    it('that does not match exact samples keeps the original ones', async () => {
      const source = createRampAudioBuffer(ONE_SECOND);
      engine.addTrack(new Clip(source));

      const samples = await exportMono({ region: { startMs: 123.4567, endMs: 456.789 } });

      expect(samples).toEqual(source.getChannelData(0).slice(5444, 20144));
    });

    it('is limited to the audio of the tracks', async () => {
      addConstant(0.5);

      const samples = await exportMono({ region: { startMs: -500, endMs: 5000 } });

      expect(samples.length).toBe(SAMPLE_RATE);
    });
  });

  describe('sampleRate', () => {
    it('is the one of the engine by default', async () => {
      engine.addTrack(new Clip(createConstantAudioBuffer({ length: 48000, sampleRate: 48000 })));

      const { sampleRate, samples } = await readMonoFloatWAV(await exportFloat());

      expect(sampleRate).toBe(SAMPLE_RATE);
      expect(samples.length).toBe(SAMPLE_RATE);
    });

    it('resamples without losing level', async () => {
      engine.addTrack(new Clip(createToneAudioBuffer({ ...ONE_SECOND, frequency: 10000 })));

      const { sampleRate, samples } = await readMonoFloatWAV(
        await exportFloat({ sampleRate: 48000 }),
      );

      expect(sampleRate).toBe(48000);
      expect(samples.length).toBe(48000);
      expect(rootMeanSquare(samples.subarray(4000, 44000))).toBeCloseTo(Math.SQRT1_2, 2);
    });

    it('removes the frequencies that do not fit instead of folding them', async () => {
      engine.addTrack(new Clip(createToneAudioBuffer({ ...ONE_SECOND, frequency: 15000 })));

      const samples = await exportMono({ sampleRate: 22050 });

      expect(rootMeanSquare(samples.subarray(2000, 20000))).toBeLessThan(0.001);
    });

    it('rejects a value the browser does not support', async () => {
      addConstant(0.5);
      const errors: Error[] = [];
      engine.on('export:error', ({ error }) => errors.push(error));

      await expect(exportFloat({ sampleRate: 1 })).rejects.toThrow();
      expect(errors).toHaveLength(1);
    });
  });

  describe('of long audio', () => {
    const LOW_RATE = 8000;
    const LONG = { length: LOW_RATE * 25, sampleRate: LOW_RATE };

    beforeEach(() => {
      engine.destroy();
      engine = new KroppAudioEngine({ sampleRate: LOW_RATE });
    });

    it('keeps every sample, with cuts and an offset between two samples', async () => {
      const source = createRampAudioBuffer({ ...LONG, channels: 2 });
      const clip = new Clip(source).removeRanges([
        { startMs: 3000, endMs: 4000 },
        { startMs: 9900, endMs: 12345.67 },
      ]);
      const track = engine.addTrack(clip);
      track.setOffset(1000.0625);

      const [left, right] = await readStereoFloatWAV(await exportFloat());

      const kept = clip.getAudioBuffer();
      const offset = left.length - kept.length;
      expect(Math.abs(offset - LOW_RATE)).toBeLessThanOrEqual(1);
      expect(left.subarray(offset)).toEqual(kept.getChannelData(0));
      expect(right.subarray(offset)).toEqual(kept.getChannelData(1));
    });

    it('ignores the changes made while exporting', async () => {
      const source = createToneAudioBuffer({ ...LONG, frequency: 440, amplitude: 0.5 });
      const track = engine.addTrack(new Clip(source), { volume: 0.8, pan: 0.5 });
      const gain = track.addEffect('gain', { amount: 0.9 });
      const compressor = track.addEffect('compressor');
      track.setFadeIn(12000);
      const points = track.volumeAutomationPoints;
      const point = points.addPoint(0, 1);
      points.addPoint(20000, 0.5);
      track.addPanPoint(15000, 0);
      track.addPanPoint(20000, -1);
      const expected = await readStereoFloatWAV(await exportFloat());

      const stopListening = engine.on('export:progress', () => {
        stopListening();
        track.volume = 0;
        track.pan = 1;
        track.setFadeIn(0);
        track.setFadeOut(25000);
        points.updatePoint(point.id, { value: 0 });
        points.setInterpolation('step');
        track.panAutomationPoints.clear();
        track.effects.updateEffectParams(gain.id, { amount: 0 });
        track.effects.updateEffectParams(compressor.id, { threshold: -60 });
        track.addEffect('eq', { low: -20 });
        track.setOffset(5000);
        track.setSelection(0, 20000);
        track.cut();
      });

      const actual = await readStereoFloatWAV(await exportFloat());

      expect(track.durationMs).toBe(5000);
      expect(actual[0]).toEqual(expected[0]);
      expect(actual[1]).toEqual(expected[1]);
    });

    it('reports its progress as it advances', async () => {
      engine.addTrack(new Clip(createConstantAudioBuffer(LONG)));
      const percents: number[] = [];
      engine.on('export:progress', ({ percent }) => percents.push(percent));

      await exportFloat();

      expect(percents.length).toBeGreaterThan(2);
      expect(percents).toEqual([...new Set(percents)].sort((a, b) => a - b));
      expect(percents.at(-1)).toBe(100);
    });

    it.each([
      { from: LOW_RATE, to: 11025 },
      { from: 11025, to: LOW_RATE },
    ])('has no clicks when it changes from $from to $to Hz', async ({ from, to }) => {
      const tone = createToneAudioBuffer({ length: from * 25, sampleRate: from, frequency: 440 });
      engine.addTrack(new Clip(tone));

      const samples = await exportMono({ sampleRate: to });

      expect(Math.abs(samples.length - to * 25)).toBeLessThanOrEqual(1);
      // WebKit on Linux delays what it resamples by an eighth of a sample of the source, always the
      // same. At 44100 Hz it is 3 microseconds.
      const delay = server.browser === 'webkit' ? 0.125 / from : 0;
      const difference = samples
        .subarray(to, to * 24)
        .reduce(
          (max, v, i) =>
            Math.max(max, Math.abs(v - Math.sin(2 * Math.PI * 440 * (i / to - delay)))),
          0,
        );
      expect(difference).toBeLessThan(0.002);
    });
  });
});

function rootMeanSquare(samples: Float32Array): number {
  return Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length);
}
