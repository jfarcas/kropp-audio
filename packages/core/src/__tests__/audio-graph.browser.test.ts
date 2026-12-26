import { describe, expect, it, vi } from 'vitest';
import { prepareTracks, startTracks, type TrackSchedule } from '../audio-graph';
import { Clip } from '../clip';
import { EventBus } from '../event-bus';
import { createMixdown } from '../mixdown';
import { Track } from '../track';
import type { TimeRange, TrackOptions } from '../types';
import { createConstantAudioBuffer, createRampAudioBuffer } from './browser-test-utils';

const SAMPLE_RATE = 8000;
const samplesIn = (ms: number) => (ms / 1000) * SAMPLE_RATE;

const ramp = createRampAudioBuffer({ length: samplesIn(1000), sampleRate: SAMPLE_RATE });
const rampSamples = ramp.getChannelData(0);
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
  startTracks(
    prepareTracks(tracks, schedule, { sampleRate: SAMPLE_RATE }),
    context.destination,
    schedule,
    {
      startTime: 0,
      fromMs,
    },
  );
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

function expectSamples(actual: Float32Array, expected: Float32Array): void {
  expect(actual.length).toBe(expected.length);
  const difference = actual.reduce((max, v, i) => Math.max(max, Math.abs(v - expected[i])), 0);
  expect(difference).toBeLessThan(1e-6);
}

describe('audio graph', () => {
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

    it('uses the original audio without copying it', () => {
      const { track } = createCutTrack();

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

      const lowest = samples.reduce((min, v) => Math.min(min, v), 1);
      const highest = samples.reduce((max, v) => Math.max(max, v), 0);
      expect(lowest).toBeCloseTo(1, 3);
      expect(highest).toBeCloseTo(1, 3);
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
});
