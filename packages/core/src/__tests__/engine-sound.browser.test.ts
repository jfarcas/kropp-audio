import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { InterpolationType } from '../automation';
import { Clip } from '../clip';
import { KroppAudioEngine } from '../engine';
import type { Track } from '../track';
import type { ExportOptions, TrackOptions } from '../types';
import {
  createConstantAudioBuffer,
  createNoiseAudioBuffer,
  createToneAudioBuffer,
  getLargestDifference,
  getLevel,
  readMonoFloatWAV,
  readNumberOfChannels,
  readStereoFloatWAV,
} from './browser-test-utils';

const SAMPLE_RATE = 8000;

/** What the user sets on a track, as it is heard in the exported audio. */
describe('sound of a track', () => {
  let engine: KroppAudioEngine;

  beforeEach(() => {
    engine = new KroppAudioEngine({ sampleRate: SAMPLE_RATE });
  });

  afterEach(() => engine.destroy());

  function addTrack(buffer: AudioBuffer, options?: TrackOptions): Track {
    return engine.addTrack(new Clip(buffer), options);
  }

  const addConstant = (options?: TrackOptions, seconds = 2) =>
    addTrack(
      createConstantAudioBuffer({ length: seconds * SAMPLE_RATE, sampleRate: SAMPLE_RATE }),
      options,
    );

  async function exportMono(options?: ExportOptions): Promise<Float32Array> {
    const blob = await engine.exportWAV({ bitDepth: 32, ...options });
    expect(await readNumberOfChannels(blob)).toBe(1);
    return (await readMonoFloatWAV(blob)).samples;
  }

  const exportStereo = async () => readStereoFloatWAV(await engine.exportWAV({ bitDepth: 32 }));

  /** `expected` gets the time of each sample. */
  function expectLevels(samples: Float32Array, expected: (timeMs: number) => number): void {
    let largest = { difference: 0, timeMs: 0 };
    samples.forEach((value, i) => {
      const timeMs = (i / SAMPLE_RATE) * 1000;
      const difference = Math.abs(value - expected(timeMs));
      if (difference > largest.difference) largest = { difference, timeMs };
    });
    expect(largest.difference, `at ${largest.timeMs} ms`).toBeLessThan(1e-4);
  }

  describe('fades', () => {
    const curves = [
      { curve: 'linear', valueAt: (t: number) => t },
      { curve: 'exponential', valueAt: (t: number) => t * t },
      { curve: 's-curve', valueAt: (t: number) => (1 - Math.cos(t * Math.PI)) / 2 },
    ] as const;

    it.each(curves)('raise and lower the volume with the $curve curve', async (fade) => {
      const track = addConstant();
      track.setFadeIn(500, fade.curve);
      track.setFadeOut(1000, fade.curve);

      expectLevels(await exportMono(), (timeMs) => {
        if (timeMs < 500) return fade.valueAt(timeMs / 500);
        return timeMs > 1000 ? fade.valueAt((2000 - timeMs) / 1000) : 1;
      });
    });

    it('stay at the edges of the clip when it is moved and trimmed', async () => {
      const track = addConstant();
      track.setFadeIn(200);
      track.setFadeOut(200);
      track.setSelection(500, 1500);
      track.trim();
      track.setOffset(250);

      expectLevels(await exportMono(), (timeMs) =>
        Math.max(0, Math.min(1, (timeMs - 250) / 200, (1250 - timeMs) / 200)),
      );
    });

    it('multiply where they overlap, and are not longer than the clip', async () => {
      const track = addConstant();
      track.setFadeIn(1500);
      track.setFadeOut(5000);

      expectLevels(
        await exportMono(),
        (timeMs) => Math.min(1, timeMs / 1500) * (1 - timeMs / 2000),
      );
    });

    it.each(curves)('change only the selections, with the $curve curve', async (fade) => {
      const track = addConstant();
      track.setSelection(250, 750);
      track.fadeSelections('in', fade.curve);
      track.setSelection(1000, 1500);
      track.fadeSelections('out', fade.curve);

      expectLevels(await exportMono(), (timeMs) => {
        if (timeMs >= 250 && timeMs < 750) return fade.valueAt((timeMs - 250) / 500);
        if (timeMs >= 1000 && timeMs < 1500) return fade.valueAt((1500 - timeMs) / 500);
        return 1;
      });
    });

    it('of the selections multiply with the ones of the clip', async () => {
      const track = addConstant();
      track.setFadeIn(2000);
      track.setSelection(500, 1500);
      track.fadeSelections('out');

      expectLevels(await exportMono(), (timeMs) => {
        const isSelected = timeMs >= 500 && timeMs < 1500;
        return (timeMs / 2000) * (isSelected ? (1500 - timeMs) / 1000 : 1);
      });
    });
  });

  describe('automation', () => {
    const smooth = (t: number) => 3 * t * t - 2 * t * t * t;
    const interpolations: [InterpolationType, (t: number) => number][] = [
      ['linear', (t) => t],
      ['smooth', smooth],
      ['step', () => 0],
    ];

    it.each(interpolations)('changes the volume with %s interpolation', async (type, valueAt) => {
      const track = addConstant({ volume: 0.5 });
      track.volumeAutomationPoints.setInterpolation(type);
      track.addVolumePoint(500, 0.2);
      track.addVolumePoint(1500, 1.2);

      expectLevels(await exportMono(), (timeMs) => {
        if (timeMs < 500) return 0.1;
        return timeMs < 1500 ? 0.5 * (0.2 + valueAt((timeMs - 500) / 1000)) : 0.6;
      });
    });

    it('is in the time of the clip, and stays on the same audio after a cut', async () => {
      const track = addConstant();
      track.volumeAutomationPoints.setInterpolation('smooth');
      track.addVolumePoint(500, 0);
      track.addVolumePoint(1500, 1);
      track.setSelection(750, 1000);
      track.cut();
      track.setOffset(250);

      const original = (timeMs: number) => smooth(Math.max(0, Math.min(1, (timeMs - 500) / 1000)));
      expectLevels(await exportMono(), (timeMs) => {
        const clipMs = timeMs - 250;
        if (clipMs < 0) return 0;
        return original(clipMs < 750 ? clipMs : clipMs + 250);
      });
    });

    it('is added to the pan of the track, and keeps the level of a mono track', async () => {
      const track = addConstant({ pan: 0.5, volume: 0.5 });
      track.addPanPoint(500, 0);
      track.addPanPoint(1500, -1);

      const [left, right] = await exportStereo();

      const panAt = (timeMs: number) => 0.5 - Math.max(0, Math.min(1, (timeMs - 500) / 1000));
      const farSide = (pan: number) => {
        const angle = (Math.abs(pan) * Math.PI) / 2;
        return (0.5 * Math.cos(angle)) / (1 + Math.sin(angle));
      };
      expectLevels(left, (timeMs) => (panAt(timeMs) > 0 ? farSide(panAt(timeMs)) : 0.5));
      expectLevels(right, (timeMs) => (panAt(timeMs) > 0 ? 0.5 : farSide(panAt(timeMs))));
    });

    it('does not move the sound past the side', async () => {
      const track = addConstant({ pan: 0.5 });
      track.addPanPoint(0, 1);

      const [left, right] = await exportStereo();

      expectLevels(left, () => 0);
      expectLevels(right, () => 1);
    });

    it('exports one channel when it leaves a mono track in the centre', async () => {
      const track = addConstant();
      track.addPanPoint(0, 0);
      track.addPanPoint(1000, 0);

      expectLevels(await exportMono(), () => 1);
    });

    it('does not change anything without points', async () => {
      const track = addConstant({ volume: 0.5 });
      track.addVolumePoint(0, 0.5);
      track.addPanPoint(0, 1);
      track.volumeAutomationPoints.clear();
      track.panAutomationPoints.clear();

      expectLevels(await exportMono(), () => 0.5);
    });
  });

  describe('effects', () => {
    const BANDS = { low: 40, mid: 950, high: 12000 };
    const RATE = 44100;

    beforeEach(() => {
      engine.destroy();
      engine = new KroppAudioEngine({ sampleRate: RATE });
    });

    const tone = (frequency: number, level = 0, seconds = 1) =>
      createToneAudioBuffer({
        length: RATE * seconds,
        sampleRate: RATE,
        frequency,
        amplitude: 10 ** (level / 20),
      });

    /** Level in dB of a tone after going through the track, once it is stable. */
    async function getToneLevel(frequency: number, setUp: (track: Track) => void, level = 0) {
      const track = addTrack(tone(frequency, level));
      setUp(track);
      const samples = await exportMono({ trackId: track.id });
      return getLevel(samples.subarray(RATE / 2)) + 10 * Math.log10(2);
    }

    describe('eq', () => {
      it('does not alter the audio with its three bands at 0 dB', async () => {
        const noise = createNoiseAudioBuffer({ length: RATE, sampleRate: RATE, channels: 2 });
        addTrack(noise).addEffect('eq');

        const [left, right] = await exportStereo();

        expect(getLargestDifference(left, noise.getChannelData(0))).toBeLessThan(1e-6);
        expect(getLargestDifference(right, noise.getChannelData(1))).toBeLessThan(1e-6);
      });

      it.each(['low', 'mid', 'high'] as const)('changes the level of the %s band', async (band) => {
        const levels = Object.fromEntries(
          await Promise.all(
            Object.entries(BANDS).map(async ([name, frequency]) => {
              const level = await getToneLevel(frequency, (t) =>
                t.addEffect('eq', { [band]: -12 }),
              );
              return [name, level];
            }),
          ),
        );

        const { [band]: changed, ...others } = levels as Record<string, number>;
        expect(changed).toBeGreaterThan(-12.1);
        expect(changed).toBeLessThan(-11.5);
        for (const level of Object.values(others)) expect(Math.abs(level)).toBeLessThan(1);
      });

      it('reaches half of the change at 300 and 3000 Hz', async () => {
        const params = { low: 6, high: -6 };
        const [low, high] = await Promise.all(
          [300, 3000].map((frequency) => getToneLevel(frequency, (t) => t.addEffect('eq', params))),
        );

        expect(low).toBeCloseTo(3, 1);
        expect(high).toBeCloseTo(-3, 1);
      });
    });

    describe('compressor', () => {
      it('keeps the level and the position of the audio under the threshold', async () => {
        const noise = createNoiseAudioBuffer({
          length: RATE,
          sampleRate: RATE,
          channels: 2,
          amplitude: 0.09,
        });
        addTrack(noise).addEffect('compressor', { threshold: -20, ratio: 12 });

        const [left, right] = await exportStereo();

        expect(getLargestDifference(left, noise.getChannelData(0))).toBeLessThan(1e-5);
        expect(getLargestDifference(right, noise.getChannelData(1))).toBeLessThan(1e-5);
      });

      it('is in time with the other tracks', async () => {
        const quiet = (value: number) =>
          createNoiseAudioBuffer({ length: RATE, sampleRate: RATE, amplitude: value });
        const compressed = addTrack(quiet(0.05));
        compressed.addEffect('compressor');
        compressed.addEffect('compressor');
        const inverted = addTrack(quiet(0.05));
        inverted.addEffect('gain', { amount: -1 });

        const mixed = await exportMono();

        expect(getLargestDifference(mixed, new Float32Array(mixed.length))).toBeLessThan(1e-5);
      });

      it.each([
        { threshold: -20, ratio: 4, level: 0, expected: -15 },
        { threshold: -20, ratio: 2, level: 0, expected: -10 },
        { threshold: -40, ratio: 4, level: -20, expected: -35 },
      ])('lowers $level dB to $expected dB with $threshold dB and $ratio:1', async (example) => {
        const { threshold, ratio, level, expected } = example;
        const constant = createConstantAudioBuffer({
          length: RATE,
          sampleRate: RATE,
          value: 10 ** (level / 20),
        });
        addTrack(constant).addEffect('compressor', { threshold, ratio });

        expect(getLevel((await exportMono()).subarray(RATE / 2))).toBeCloseTo(expected, 2);
      });

      it('lowers the high tones as much as the low ones', async () => {
        const setUp = (track: Track) => track.addEffect('compressor', { threshold: -20, ratio: 4 });
        const levels = await Promise.all(
          [1000, 5000, 12000].map((frequency) => getToneLevel(frequency, setUp, -6)),
        );

        for (const level of levels) expect(level).toBeCloseTo(levels[0], 1);
      });

      it('keeps the audio at the end of the clip', async () => {
        const constant = { length: RATE, sampleRate: RATE, value: 0.05 };
        addTrack(createConstantAudioBuffer(constant)).addEffect('compressor');

        const samples = await exportMono();

        expect(samples.at(-1)).toBeCloseTo(0.05, 5);
      });

      it('takes longer to act with a longer attack, and to stop with a longer release', async () => {
        const steps = createConstantAudioBuffer({
          length: RATE * 2,
          sampleRate: RATE,
          value: 0.05,
        });
        steps.getChannelData(0).fill(0.8, RATE / 2, RATE);
        const compressor = addTrack(steps).addEffect('compressor');
        const { effects } = engine.getAllTracks()[0];
        const levelsAt = async (params: Record<string, number>) => {
          effects.updateEffectParams(compressor.id, params);
          const samples = await exportMono();
          return [510, 1050].map((ms) => {
            const i = (ms / 1000) * RATE;
            return 20 * Math.log10(samples[i] / steps.getChannelData(0)[i]);
          });
        };

        const [fastAttack, fastRelease] = await levelsAt({ attack: 0.001, release: 0.05 });
        const [slowAttack, slowRelease] = await levelsAt({ attack: 0.1, release: 0.5 });

        expect(fastAttack).toBeLessThan(-13);
        expect(slowAttack).toBeGreaterThan(-8);
        expect(fastRelease).toBeGreaterThan(-0.5);
        expect(slowRelease).toBeLessThan(-6);
      });
    });

    describe('pan', () => {
      it('moves a mono track to a side and keeps its level', async () => {
        addTrack(tone(440)).addEffect('pan', { amount: -1 });

        const [left, right] = await exportStereo();

        expect(getLargestDifference(left, tone(440).getChannelData(0))).toBeLessThan(1e-5);
        expect(getLevel(right)).toBeLessThan(-100);
      });

      it.each([
        { amount: -1, pan: 1, left: 0 },
        { amount: 1, pan: 1, left: 0 },
        { amount: 0.5, pan: 0, left: Math.SQRT2 - 1 },
      ])('keeps the level of a mono track that is also panned ($amount, $pan)', async (example) => {
        const { amount, pan, left } = example;
        const constant = createConstantAudioBuffer({ length: RATE, sampleRate: RATE });
        addTrack(constant, { pan }).addEffect('pan', { amount });

        const channels = await exportStereo();

        expect(channels[0][1000]).toBeCloseTo(left, 5);
        expect(channels[1][1000]).toBeCloseTo(1, 5);
      });
    });

    describe('normalize', () => {
      it('brings the peak of what is left of the clip to its target', async () => {
        const audio = tone(440, -20);
        audio.getChannelData(0)[100] = 1;
        const track = addTrack(audio);
        track.setSelection(0, 10);
        track.cut();
        track.addEffect('normalize', { target: 0.8 });

        expect(getPeak(await exportMono())).toBeCloseTo(0.8, 4);
      });

      it('takes into account the gain before it, not after it', async () => {
        const track = addTrack(tone(440, -20));
        track.addEffect('gain', { amount: 3 });
        track.addEffect('normalize', { target: 0.8 });
        track.addEffect('gain', { amount: 0.5 });
        track.addEffect('normalize', { target: 0.6 });
        track.addEffect('gain', { amount: 0.5 });

        expect(getPeak(await exportMono())).toBeCloseTo(0.3, 4);
      });

      it('leaves silence as it is', async () => {
        const track = addTrack(
          createConstantAudioBuffer({ length: RATE, sampleRate: RATE, value: 0 }),
        );
        track.addEffect('normalize');

        expect(getPeak(await exportMono())).toBe(0);
      });
    });

    it('are applied in their order', async () => {
      const compressor = { threshold: -20, ratio: 4 };
      const gainFirst = await getToneLevel(
        1000,
        (track) => {
          track.addEffect('compressor', compressor);
          const gain = track.addEffect('gain', { amount: 0.1 });
          track.effects.moveEffect(gain.id, 0);
        },
        0,
      );
      const gainLast = await getToneLevel(1000, (track) => {
        track.addEffect('compressor', compressor);
        track.addEffect('gain', { amount: 0.1 });
      });

      expect(gainFirst).toBeCloseTo(-20, 1);
      expect(gainLast).toBeLessThan(-34);
    });

    it('are not heard while they are bypassed', async () => {
      const level = await getToneLevel(1000, (track) => {
        for (const type of ['eq', 'compressor', 'gain', 'pan'] as const) {
          const effect = track.addEffect(type, { mid: -12, amount: 0.5 });
          track.effects.setBypassed(effect.id, true);
        }
      });

      expect(level).toBeCloseTo(0, 3);
    });

    it('fade the audio before a compressor in its place of the clip', async () => {
      const track = addTrack(
        createConstantAudioBuffer({ length: RATE, sampleRate: RATE, value: 0.09 }),
      );
      track.addEffect('fade-in', { durationMs: 500, curve: 1 });
      track.addEffect('compressor');
      track.addEffect('fade-out', { durationMs: 250, curve: 0 });

      const samples = await exportMono();

      for (const [ms, expected] of [
        [100, 0.04],
        [400, 0.64],
        [600, 1],
        [880, 0.48],
      ]) {
        expect(samples[(ms / 1000) * RATE] / 0.09).toBeCloseTo(expected, 3);
      }
    });
  });
});

function getPeak(samples: Float32Array): number {
  return samples.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
}
