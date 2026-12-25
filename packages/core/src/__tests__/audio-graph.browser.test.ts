import { describe, expect, it } from 'vitest';
import { prepareTracks, startTracks, type TrackSchedule } from '../audio-graph';
import { Clip } from '../clip';
import { EventBus } from '../event-bus';
import { Track } from '../track';
import type { TrackOptions } from '../types';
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
  startTracks(prepareTracks(tracks, schedule), context.destination, schedule, {
    startTime: 0,
    fromMs,
  });
  return context.startRendering();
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

    expect(prepareTracks([createTrack(ramp, 2000)], { range })).toEqual([]);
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
