import { beforeAll, describe, expect, it, vi } from 'vitest';
import { server } from 'vitest/browser';
import {
  getLeadSeconds,
  prepareTracks,
  scheduleCurves,
  startTracks,
  type TrackSchedule,
  updateMix,
} from '../audio-graph';
import { Clip } from '../clip';
import { BLOCK_SAMPLES } from '../curve-follower';
import { measureCompressor } from '../effect-nodes';
import type { EffectType } from '../effects';
import { EventBus } from '../event-bus';
import { createMixdown } from '../mixdown';
import { Track } from '../track';
import type { TimeRange, TrackOptions } from '../types';
import {
  createConstantAudioBuffer,
  createRampAudioBuffer,
  createToneAudioBuffer,
  getLargestDifference,
  getLevel,
} from './browser-test-utils';

const SAMPLE_RATE = 8000;
const samplesIn = (ms: number) => (ms / 1000) * SAMPLE_RATE;

const ramp = createRampAudioBuffer({ length: samplesIn(1000), sampleRate: SAMPLE_RATE });
// A copy, because a browser can take the memory of a buffer back when a node uses it.
const rampSamples = ramp.getChannelData(0).slice();
const constant = createConstantAudioBuffer({ length: samplesIn(1000), sampleRate: SAMPLE_RATE });

function createTrack(source: AudioBuffer, offsetMs = 0, options?: TrackOptions): Track {
  const track = new Track('track', new EventBus(), options);
  track.setClip(new Clip(source, { offsetMs }));
  return track;
}

async function render(
  tracks: Track[],
  durationMs: number,
  schedule: TrackSchedule,
  fromMs?: number,
): Promise<AudioBuffer> {
  const context = new OfflineAudioContext(2, samplesIn(durationMs), SAMPLE_RATE);
  const prepared = prepareTracks(tracks, schedule, { sampleRate: SAMPLE_RATE });
  startTracks(prepared, context.destination, schedule, { startTime: 0, fromMs });
  return context.startRendering();
}

/** The mix of a range that is rendered at once. */
async function mixdown(tracks: Track[], range: TimeRange): Promise<AudioBuffer> {
  const { chunks } = await createMixdown(tracks, range, {
    mixSampleRate: SAMPLE_RATE,
    sampleRate: SAMPLE_RATE,
  });
  const rendered: AudioBuffer[] = [];
  for await (const chunk of chunks) rendered.push(chunk);
  expect(rendered).toHaveLength(1);
  return rendered[0];
}

/**
 * Does something when the rendering reaches a time, with the time of the context. A browser that
 * cannot suspend the rendering does it before starting: everything is scheduled at absolute times.
 */
function doAt(context: OfflineAudioContext, seconds: number, action: (now: number) => void): void {
  if (!('suspend' in context)) {
    const blockSeconds = BLOCK_SAMPLES / SAMPLE_RATE;
    action(Math.ceil(seconds / blockSeconds) * blockSeconds);
    return;
  }
  context.suspend(seconds).then(() => {
    action(context.currentTime);
    context.resume();
  });
}

function expectSamples(actual: Float32Array, expected: Float32Array): void {
  expect(actual.length).toBe(expected.length);
  const difference = actual.reduce((max, v, i) => Math.max(max, Math.abs(v - expected[i])), 0);
  expect(difference).toBeLessThan(1e-6);
}

describe('audio graph', () => {
  beforeAll(measureCompressor);

  it('places a track at its offset, with silence before it', async () => {
    const result = await render([createTrack(ramp, 250)], 1250, {
      range: { startMs: 0, endMs: 1250 },
    });

    const expected = new Float32Array(samplesIn(1250));
    expected.set(rampSamples, samplesIn(250));
    expectSamples(result.getChannelData(0), expected);
  });

  it('leaves out the part of a track before the start of the timeline', async () => {
    const result = await render([createTrack(ramp, -250)], 750, {
      range: { startMs: 0, endMs: 750 },
    });

    expectSamples(result.getChannelData(0), rampSamples.subarray(samplesIn(250)));
  });

  it('plays only the range', async () => {
    const result = await render([createTrack(ramp)], 500, {
      range: { startMs: 250, endMs: 500 },
    });

    const expected = new Float32Array(samplesIn(500));
    expected.set(rampSamples.subarray(samplesIn(250), samplesIn(500)));
    expectSamples(result.getChannelData(0), expected);
  });

  it('prepares only the tracks that sound in the range', () => {
    const range = { startMs: 0, endMs: 1000 };

    expect(
      prepareTracks([createTrack(ramp, 2000)], { range }, { sampleRate: SAMPLE_RATE }),
    ).toEqual([]);
  });

  it('starts from a position within the range', async () => {
    const schedule = { range: { startMs: 250, endMs: 750 } };

    const result = await render([createTrack(ramp)], 500, schedule, 500);

    const expected = new Float32Array(samplesIn(500));
    expected.set(rampSamples.subarray(samplesIn(500), samplesIn(750)));
    expectSamples(result.getChannelData(0), expected);
  });

  it('starts a repeated range from a position within it', async () => {
    const schedule = { range: { startMs: 250, endMs: 500 }, loop: true };

    const result = await render([createTrack(ramp)], 250, schedule, 375);

    const expected = new Float32Array(samplesIn(250));
    expected.set(rampSamples.subarray(samplesIn(375), samplesIn(500)));
    expected.set(rampSamples.subarray(samplesIn(250), samplesIn(375)), samplesIn(125));
    expectSamples(result.getChannelData(0), expected);
  });

  it('repeats the range without gaps and keeps the tracks in sync', async () => {
    const late = createTrack(ramp, 375);
    const early = createTrack(constant, -625);

    const result = await render([late, early], 750, {
      range: { startMs: 250, endMs: 500 },
      loop: true,
    });

    const pass = new Float32Array(samplesIn(250));
    pass.fill(1, 0, samplesIn(125));
    pass.set(rampSamples.subarray(0, samplesIn(125)), samplesIn(125));
    const expected = new Float32Array(samplesIn(750));
    for (let i = 0; i < 3; i++) expected.set(pass, i * pass.length);
    expectSamples(result.getChannelData(0), expected);
  });

  describe('with cuts', () => {
    const cuts = [
      { startMs: 100, endMs: 200 },
      { startMs: 400, endMs: 450 },
      { startMs: 700.3, endMs: 733.9 },
    ];

    function createCutTrack(offsetMs = 0): { track: Track; clip: Clip; joined: Float32Array } {
      const track = createTrack(ramp, offsetMs);
      const clip = new Clip(ramp, { offsetMs }).removeRanges(cuts);
      track.setClip(clip);
      return { track, clip, joined: clip.getAudioBuffer().getChannelData(0) };
    }

    it('uses the original audio without copying it, also with effects', () => {
      const { track } = createCutTrack();
      track.addEffect('gain', { amount: 0.5 });

      const [prepared] = prepareTracks(
        [track],
        { range: { startMs: 0, endMs: 1000 } },
        { sampleRate: SAMPLE_RATE },
      );

      expect(prepared.clip.segments.every(({ source }) => source === ramp)).toBe(true);
    });

    it('plays the kept audio without gaps', async () => {
      const { track, clip, joined } = createCutTrack(250);

      const result = await render([track], 1250, { range: { startMs: 0, endMs: 1250 } });

      const expected = new Float32Array(samplesIn(1250));
      expected.set(joined, samplesIn(250));
      expect(clip.segments.length).toBe(4);
      expectSamples(result.getChannelData(0), expected);
    });

    it('renders the kept audio as a single source, because each one slows down the export', async () => {
      const { track, joined } = createCutTrack();
      const createSource = vi.spyOn(OfflineAudioContext.prototype, 'createBufferSource');

      const result = await mixdown([track], { startMs: 0, endMs: 750 });

      expect(createSource).toHaveBeenCalledTimes(1);
      expectSamples(result.getChannelData(0), joined.subarray(0, samplesIn(750)));
      createSource.mockRestore();
    });

    it('starts and ends within the kept audio', async () => {
      const { track, joined } = createCutTrack();
      const schedule = { range: { startMs: 50, endMs: 600 } };

      const result = await render([track], 600, schedule, 150);

      const expected = new Float32Array(samplesIn(600));
      expected.set(joined.subarray(samplesIn(150), samplesIn(600)));
      expectSamples(result.getChannelData(0), expected);
    });

    it('keeps the original samples when it starts between two of them', async () => {
      const { track, joined } = createCutTrack();
      const schedule = { range: { startMs: 0, endMs: 1000 } };

      const result = await render([track], 500, schedule, 150.04);

      const start = samplesIn(150);
      expectSamples(result.getChannelData(0), joined.subarray(start, start + samplesIn(500)));
    });

    it('repeats a range that contains cuts', async () => {
      const { track, joined } = createCutTrack();

      const result = await render([track], 1000, {
        range: { startMs: 50, endMs: 550 },
        loop: true,
      });

      const pass = joined.subarray(samplesIn(50), samplesIn(550));
      const expected = new Float32Array(samplesIn(1000));
      expected.set(pass);
      expected.set(pass, pass.length);
      expectSamples(result.getChannelData(0), expected);
    });

    it('applies the effects to the kept audio', async () => {
      const { track, joined } = createCutTrack();
      track.addEffect('gain', { amount: 0.5 });

      const result = await render([track], 500, { range: { startMs: 0, endMs: 500 } });

      const expected = joined.subarray(0, samplesIn(500)).map((v) => v / 2);
      expectSamples(result.getChannelData(0), expected);
    });

    it('has no clicks when its sample rate is not the one of the context', async () => {
      const constantTrack = createTrack(constant);
      constantTrack.setClip(new Clip(constant).removeRanges(cuts));
      const schedule = { range: { startMs: 0, endMs: 1000 } };
      const context = new OfflineAudioContext(2, 44100 * 0.8, 44100);

      startTracks(
        prepareTracks([constantTrack], schedule, context),
        context.destination,
        schedule,
        {
          startTime: 0,
        },
      );
      const samples = (await context.startRendering()).getChannelData(0);

      // Firefox filters the audio when it changes its rate. The ends of the track ring for less than
      // 2 ms, and a constant goes up and down by 0.0019 (-54 dB). A click would be 0.8.
      const { endSamples, tolerance } =
        server.browser === 'firefox'
          ? { endSamples: 88, tolerance: 0.002 }
          : { endSamples: 0, tolerance: 0.0005 };
      const kept = samples.subarray(endSamples, samples.length - endSamples);
      expect(
        getLargestDifference(
          kept,
          kept.map(() => 1),
        ),
      ).toBeLessThan(tolerance);
    });
  });

  describe('with joined sources', () => {
    const range = { startMs: 0, endMs: 1500 };
    const inverted = createRampAudioBuffer({ length: samplesIn(1000), sampleRate: SAMPLE_RATE });
    inverted.copyToChannel(
      rampSamples.map((v) => -v),
      0,
    );
    // The cut goes from the first source to the second one.
    const expected = new Float32Array(samplesIn(1500));
    expected.set(rampSamples.subarray(0, samplesIn(750)));
    expected.set(inverted.getChannelData(0).subarray(samplesIn(250)), samplesIn(750));

    function createJoinedTrack(): Track {
      const track = createTrack(ramp);
      const joined = Clip.join([new Clip(ramp), new Clip(inverted)]);
      track.setClip(joined.removeRanges([{ startMs: 750, endMs: 1250 }]));
      return track;
    }

    it('plays them without gaps after a cut that goes from one to the next', async () => {
      const result = await render([createJoinedTrack()], 1500, { range });

      expectSamples(result.getChannelData(0), expected);
    });

    it('sounds the same in a loop, exported and with effects', async () => {
      const withEffect = createJoinedTrack();
      withEffect.addEffect('gain', { amount: 1 });

      const results = await Promise.all([
        render([createJoinedTrack()], 1500, { range, loop: true }),
        mixdown([createJoinedTrack()], range),
        render([withEffect], 1500, { range }),
      ]);

      for (const result of results) expectSamples(result.getChannelData(0), expected);
    });

    it('plays a mono source on both sides when another one is stereo', async () => {
      const stereo = createRampAudioBuffer({
        length: samplesIn(500),
        sampleRate: SAMPLE_RATE,
        channels: 2,
      });
      const track = createTrack(ramp);
      track.setClip(Clip.join([new Clip(ramp), new Clip(stereo)]));

      const results = await Promise.all([
        render([track], 1500, { range }),
        render([track], 1500, { range, loop: true }),
        mixdown([track], range),
      ]);

      for (const result of results) {
        for (const channel of [0, 1]) {
          const samples = new Float32Array(samplesIn(1500));
          samples.set(rampSamples);
          samples.set(stereo.getChannelData(channel), samplesIn(1000));
          expectSamples(result.getChannelData(channel), samples);
        }
      }
    });
  });

  it('applies volume and pan', async () => {
    const result = await render([createTrack(constant, 0, { volume: 0.5, pan: 1 })], 10, {
      range: { startMs: 0, endMs: 1000 },
    });

    expect(result.getChannelData(0)[0]).toBeCloseTo(0, 5);
    expect(result.getChannelData(1)[0]).toBeCloseTo(0.5, 5);
  });

  it.each([
    { pan: -1, left: 1, right: 0 },
    { pan: -0.5, left: 1, right: Math.SQRT2 - 1 },
    { pan: 0, left: 1, right: 1 },
    { pan: 0.5, left: Math.SQRT2 - 1, right: 1 },
  ])('keeps the level of a mono track on the side it is panned to ($pan)', async (expected) => {
    const result = await render([createTrack(constant, 0, { pan: expected.pan })], 10, {
      range: { startMs: 0, endMs: 1000 },
    });

    expect(result.getChannelData(0)[0]).toBeCloseTo(expected.left, 5);
    expect(result.getChannelData(1)[0]).toBeCloseTo(expected.right, 5);
  });

  it('moves the audio of a stereo track to the side it is panned to', async () => {
    const stereo = new AudioBuffer({ length: 80, sampleRate: SAMPLE_RATE, numberOfChannels: 2 });
    stereo.getChannelData(0).fill(0.25);
    stereo.getChannelData(1).fill(0.5);

    const result = await render([createTrack(stereo, 0, { pan: 1 })], 10, {
      range: { startMs: 0, endMs: 10 },
    });

    expect(result.getChannelData(0)[0]).toBeCloseTo(0, 5);
    expect(result.getChannelData(1)[0]).toBeCloseTo(0.75, 5);
  });

  describe('with fades and automation', () => {
    function createShapedTrack(): Track {
      const track = createTrack(constant, 100, { volume: 0.8 });
      track.setFadeIn(400, 's-curve');
      track.setFadeOut(500, 'exponential');
      track.addVolumePoint(200, 1);
      track.addVolumePoint(600, 0.5);
      track.addPanPoint(300, 0);
      track.addPanPoint(500, 1);
      return track;
    }
    const range = { startMs: 250, endMs: 750 };

    it('changes the level in the same place when it starts in the middle', async () => {
      const [whole, part] = await Promise.all([
        render([createShapedTrack()], 500, { range }),
        render([createShapedTrack()], 250, { range }, 500),
      ]);

      const half = whole.getChannelData(1).subarray(samplesIn(250));
      expect(half[0]).toBeGreaterThan(0.1);
      expect(getLargestDifference(part.getChannelData(1), half)).toBeLessThan(1e-4);
    });

    it('repeats them in each pass of a loop', async () => {
      const [once, repeated] = await Promise.all([
        render([createShapedTrack()], 500, { range }),
        render([createShapedTrack()], 1750, { range, loop: true }, 500),
      ]);

      for (const channel of [0, 1]) {
        const pass = once.getChannelData(channel);
        const expected = new Float32Array(samplesIn(1750));
        expected.set(pass.subarray(samplesIn(250)));
        for (let ms = 250; ms < 1750; ms += 500) expected.set(pass, samplesIn(ms));
        expect(getLargestDifference(repeated.getChannelData(channel), expected)).toBeLessThan(1e-4);
      }
    });

    it('repeats them when the loop does not last a whole number of samples', async () => {
      const track = createTrack(constant);
      track.setFadeIn(1000);
      // Its samples last 5.5125 of the context.
      const schedule = { range: { startMs: 0, endMs: 100.125 }, loop: true };
      const context = new OfflineAudioContext(2, 44100, 44100);
      const prepared = prepareTracks([track], schedule, context);

      startTracks(prepared, context.destination, schedule, { startTime: 0 });
      const samples = (await context.startRendering()).getChannelData(0);

      for (let pass = 0; pass < 9; pass++) {
        const middle = Math.round((pass + 0.5) * 0.100125 * 44100);
        expect(samples[middle]).toBeCloseTo(0.05, 3);
      }
    });

    it('repeats the audio in time through a compressor', async () => {
      const schedule = { range, loop: true };
      const renderLoop = async (effects: EffectType[]) => {
        const track = createTrack(ramp, 100, { volume: 0.05 });
        track.addEffect('gain', { amount: 0.05 });
        for (const type of effects) track.addEffect(type);
        const prepared = prepareTracks([track], schedule, { sampleRate: SAMPLE_RATE });
        const startTime = 0.2;
        const context = new OfflineAudioContext(1, samplesIn(1700), SAMPLE_RATE);
        startTracks(prepared, context.destination, schedule, { startTime, fromMs: 500 });
        return (await context.startRendering()).getChannelData(0);
      };

      const [plain, compressed] = await Promise.all([renderLoop([]), renderLoop(['compressor'])]);

      expect(plain[samplesIn(1600)]).toBeGreaterThan(1e-4);
      expect(getLargestDifference(compressed, plain)).toBeLessThan(1e-6);
    });

    it('keeps repeating them for as long as it plays', async () => {
      const schedule = { range, loop: true };
      const context = new OfflineAudioContext(2, samplesIn(30000), SAMPLE_RATE);
      const prepared = prepareTracks([createShapedTrack()], schedule, context);
      const scheduled = startTracks(prepared, context.destination, schedule, { startTime: 0 });
      for (let seconds = 1; seconds < 30; seconds++) {
        doAt(context, seconds, (now) => scheduleCurves(scheduled, now));
      }

      const samples = (await context.startRendering()).getChannelData(0);

      const firstPass = samples.subarray(0, samplesIn(500));
      const lastPass = samples.subarray(samplesIn(29500));
      expect(getLargestDifference(lastPass, firstPass)).toBeLessThan(1e-4);
    });
  });

  describe('gaps', () => {
    const schedule = {
      range: { startMs: 100, endMs: 900 },
      gaps: [
        { startMs: 300, endMs: 400 },
        { startMs: 600, endMs: 700 },
      ],
    };
    const PLAYED_MS = 600;
    const played = joinSamples([100, 300], [400, 600], [700, 900]);

    function joinSamples(...ranges: [number, number][]): Float32Array {
      return Float32Array.from(
        ranges.flatMap(([startMs, endMs]) => [
          ...rampSamples.subarray(samplesIn(startMs), samplesIn(endMs)),
        ]),
      );
    }

    /** What sounds if the gaps, and what is outside the range, are cut. */
    function trimToSchedule(track: Track): Track {
      const offsetMs = track.getClip()?.getOffsetMs() ?? 0;
      for (const [startMs, endMs] of [
        [100, 300],
        [400, 600],
        [700, 900],
      ]) {
        track.addSelection(startMs - offsetMs, endMs - offsetMs);
      }
      track.trim();
      track.setOffset(0);
      return track;
    }

    async function renderSchedule(track: Track, loop = false): Promise<Float32Array> {
      const prepared = prepareTracks([track], { ...schedule, loop }, { sampleRate: SAMPLE_RATE });
      return renderPrepared(prepared, { ...schedule, loop });
    }

    async function renderPrepared(
      prepared: ReturnType<typeof prepareTracks>,
      options: TrackSchedule,
    ): Promise<Float32Array> {
      const startTime = getLeadSeconds(prepared, SAMPLE_RATE);
      const length = Math.round(startTime * SAMPLE_RATE) + samplesIn(PLAYED_MS);
      const context = new OfflineAudioContext(2, length, SAMPLE_RATE);
      startTracks(prepared, context.destination, options, { startTime });
      const rendered = await context.startRendering();
      return rendered.getChannelData(0).slice(-samplesIn(PLAYED_MS));
    }

    it('are skipped, without silence between the parts', async () => {
      const result = await render([createTrack(ramp)], PLAYED_MS, schedule);

      expectSamples(result.getChannelData(0), played);
    });

    it('are skipped when it starts from a position within the range', async () => {
      const result = await render([createTrack(ramp)], 300, schedule, 500);

      expectSamples(result.getChannelData(0), joinSamples([500, 600], [700, 900]));
    });

    it.each([
      { place: 'in a gap', offsetMs: 350, silenceMs: 200, sound: [50, 250] },
      { place: 'in a part that sounds', offsetMs: 450, silenceMs: 250, sound: [0, 150] },
    ])('keep in time a track that starts $place', async ({ offsetMs, silenceMs, sound }) => {
      const result = await render([createTrack(ramp, offsetMs)], PLAYED_MS, schedule);

      const samples = result.getChannelData(0);
      const [startMs, endMs] = sound;
      expectSamples(samples.slice(0, samplesIn(silenceMs)), new Float32Array(samplesIn(silenceMs)));
      expectSamples(
        samples.slice(samplesIn(silenceMs), samplesIn(silenceMs + endMs - startMs)),
        joinSamples([startMs, endMs]),
      );
    });

    it('leave out a track that only sounds in them', () => {
      const short = createConstantAudioBuffer({ length: samplesIn(50), sampleRate: SAMPLE_RATE });

      const prepared = prepareTracks([createTrack(short, 320)], schedule, {
        sampleRate: SAMPLE_RATE,
      });

      expect(prepared).toEqual([]);
    });

    it.each<[string, (track: Track) => void]>([
      ['automation', shapeTrack],
      ['a filter', (track) => track.addEffect('eq', { low: 6, high: -6 })],
      ['a compressor', (track) => track.addEffect('compressor')],
    ])('sound like cutting them, with %s', async (_name, change) => {
      const [track, trimmed] = [createTrack(ramp), createTrack(ramp)];
      for (const t of [track, trimmed]) change(t);

      const actual = await renderSchedule(track);

      trimToSchedule(trimmed);
      const range = { startMs: 0, endMs: PLAYED_MS };
      const prepared = prepareTracks([trimmed], { range }, { sampleRate: SAMPLE_RATE });
      const expected = await renderPrepared(prepared, { range });
      expect(getLevel(actual)).toBeGreaterThan(-40);
      expect(getLargestDifference(actual, expected)).toBeLessThan(1e-4);
    });

    function shapeTrack(track: Track): void {
      track.addVolumePoint(200, 1);
      track.addVolumePoint(500, 0.2);
      track.addVolumePoint(800, 0.8);
    }

    it('are skipped in every pass of a loop', async () => {
      const result = await render([createTrack(ramp)], 3 * PLAYED_MS, { ...schedule, loop: true });

      expectSamples(result.getChannelData(0), Float32Array.from([...played, ...played, ...played]));
    });

    it('keep the automation in time in every pass of a loop', async () => {
      const track = createTrack(ramp);
      shapeTrack(track);
      const once = await renderSchedule(track);

      const result = await render([track], 3 * PLAYED_MS, { ...schedule, loop: true });

      const samples = result.getChannelData(0);
      for (const pass of [0, 1, 2]) {
        const start = samplesIn(pass * PLAYED_MS);
        const heard = samples.subarray(start, start + samplesIn(PLAYED_MS));
        expect(getLargestDifference(heard, once)).toBeLessThan(1e-4);
      }
    });
  });

  describe('changes while it sounds', () => {
    const range = { startMs: 0, endMs: 1000 };
    const tone = createToneAudioBuffer({
      length: samplesIn(1000),
      sampleRate: SAMPLE_RATE,
      frequency: 40,
    });

    /** Renders one second of a track that is changed after half a second. */
    async function renderChange(track: Track, change: () => void): Promise<Float32Array[]> {
      const schedule = { range };
      const prepared = prepareTracks([track], schedule, { sampleRate: SAMPLE_RATE });
      const startTime = getLeadSeconds(prepared, SAMPLE_RATE);
      const context = new OfflineAudioContext(2, (startTime + 1) * SAMPLE_RATE, SAMPLE_RATE);
      const scheduled = startTracks(prepared, context.destination, schedule, { startTime });
      doAt(context, startTime + 0.512, (now) => {
        change();
        expect(updateMix(scheduled, [track], now)).toBe(true);
      });
      const rendered = await context.startRendering();
      return [0, 1].map((ch) => rendered.getChannelData(ch).subarray(-samplesIn(1000)));
    }

    const getLargestStep = (samples: Float32Array) =>
      getLargestDifference(samples.subarray(1), samples.subarray(0, -1));

    it.each<[string, (track: Track) => void]>([
      ['fade in', (track) => track.setFadeIn(1000)],
      ['fade out', (track) => track.setFadeOut(800, 'exponential')],
      ['volume automation', (track) => track.addVolumePoint(0, 0.2)],
      ['volume', (track) => Object.assign(track, { volume: 0 })],
      ['volume and mute', (track) => Object.assign(track, { volume: 0.5, muted: true })],
      ['pan', (track) => Object.assign(track, { pan: 1 })],
      ['pan automation', (track) => track.addPanPoint(0, -1)],
    ])('applies %s without clicks', async (_name, change) => {
      const track = createTrack(constant);
      const changed = createTrack(constant);
      change(changed);
      const expected = await render([changed], 1000, { range });

      const channels = await renderChange(track, () => change(track));

      const after = samplesIn(560);
      channels.forEach((samples, ch) => {
        expect(samples.subarray(0, samplesIn(512)).every((v) => v === 1)).toBe(true);
        const difference = getLargestDifference(
          samples.subarray(after),
          expected.getChannelData(ch).subarray(after),
        );
        expect(difference).toBeLessThan(1e-4);
        expect(getLargestStep(samples)).toBeLessThan(0.015);
      });
    });

    it('follows a value that changes again before the previous change ends', async () => {
      const track = createTrack(constant);
      track.setFadeIn(700, 's-curve');
      const schedule = { range };
      const context = new OfflineAudioContext(1, samplesIn(1000), SAMPLE_RATE);
      const prepared = prepareTracks([track], schedule, context);
      const scheduled = startTracks(prepared, context.destination, schedule, { startTime: 0 });
      for (let i = 0; i < 10; i++) {
        doAt(context, 0.32 + i * 0.016, (now) => {
          track.volume = i % 2 === 0 ? 0.2 : 1;
          track.setFadeIn(700 - i * 10, 's-curve');
          updateMix(scheduled, [track], now);
        });
      }

      const samples = (await context.startRendering()).getChannelData(0);

      expect(getLargestStep(samples)).toBeLessThan(0.01);
      expect(samples.at(-1)).toBeCloseTo(1, 5);
    });

    it.each([
      { type: 'gain', params: { amount: 0.25 }, expected: -12.04 },
      { type: 'eq', params: { low: -12 }, expected: -11.8 },
      { type: 'normalize', params: { target: 0.5 }, expected: -6.02 },
    ] as const)('applies the parameters of $type without clicks', async (example) => {
      const { type, params, expected } = example;
      const track = createTrack(tone);
      const { id } = track.addEffect(type);

      const [samples] = await renderChange(track, () =>
        track.effects.updateEffectParams(id, params),
      );

      const levelBetween = (startMs: number, endMs: number) =>
        getLevel(samples.subarray(samplesIn(startMs), samplesIn(endMs))) + 10 * Math.log10(2);
      expect(levelBetween(250, 500)).toBeCloseTo(0, 1);
      expect(Math.abs(levelBetween(750, 1000) - expected)).toBeLessThan(0.5);
      // The one of the tone is 0.0314. Firefox changes the equalizer once per block, which is 16 ms
      // at this sample rate. The playback tests check it at 44100 Hz.
      const isSteppedChange = type === 'eq' && server.browser === 'firefox';
      expect(getLargestStep(samples)).toBeLessThan(isSteppedChange ? 0.08 : 0.04);
    });

    it('lowers the level with its attack when a compressor changes', async () => {
      const track = createTrack(constant);
      const { id } = track.addEffect('compressor', { ratio: 1, attack: 0.05 });

      const [samples] = await renderChange(track, () =>
        track.effects.updateEffectParams(id, { threshold: -40, ratio: 4 }),
      );

      expect(samples[samplesIn(500)]).toBeCloseTo(1, 3);
      expect(getLevel(samples.subarray(samplesIn(900)))).toBeCloseTo(-30, 1);
      expect(Math.max(...samples)).toBeLessThan(1.001);
      expect(getLargestStep(samples)).toBeLessThan(0.03);
    });

    it('keeps the audio under both thresholds as it is when a compressor changes', async () => {
      const quiet = createToneAudioBuffer({
        length: samplesIn(1000),
        sampleRate: SAMPLE_RATE,
        frequency: 40,
        amplitude: 0.01,
      });
      const track = createTrack(quiet);
      const { id } = track.addEffect('compressor', { threshold: -10, ratio: 2 });

      const [samples] = await renderChange(track, () =>
        track.effects.updateEffectParams(id, { threshold: -30, ratio: 20 }),
      );

      expect(getLargestDifference(samples, quiet.getChannelData(0))).toBeLessThan(1e-6);
    });

    it('needs to start the track again when its chain of effects changes', () => {
      const track = createTrack(constant);
      const first = track.addEffect('gain');
      const second = track.addEffect('eq');
      const context = new OfflineAudioContext(1, 1, SAMPLE_RATE);
      const start = () => {
        const prepared = prepareTracks([track], { range }, context);
        return startTracks(prepared, context.destination, { range }, { startTime: 0 });
      };

      const results = [
        () => track.effects.moveEffect(second.id, 0),
        () => track.effects.setBypassed(first.id, true),
        () => track.removeEffect(second.id),
        () => track.addEffect('pan'),
      ].map((change) => {
        const scheduled = start();
        change();
        return updateMix(scheduled, [track], 0);
      });

      expect(results).toEqual([false, false, false, false]);
    });
  });
});
