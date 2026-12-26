import { describe, expect, it } from 'vitest';
import { getLeadSeconds, prepareTracks, startTracks } from '../audio-graph';
import { Clip } from '../clip';
import { measureCompressor } from '../effect-nodes';
import type { EffectType } from '../effects';
import { EventBus } from '../event-bus';
import { createMixdown, type Mixdown } from '../mixdown';
import { Track } from '../track';
import type { TimeRange, TrackOptions } from '../types';
import { createNoiseAudioBuffer, getLargestDifference } from './browser-test-utils';

const SAMPLE_RATE = 44100;
const SECONDS = 34;

/** Noise whose level goes up and down, with silences, so a compressor is always changing. */
const source = createNoiseAudioBuffer({
  length: SECONDS * SAMPLE_RATE,
  sampleRate: SAMPLE_RATE,
  channels: 2,
});
for (const channel of [0, 1]) {
  const samples = source.getChannelData(channel);
  for (let i = 0; i < samples.length; i++) {
    const seconds = i / SAMPLE_RATE;
    samples[i] *= Math.max(0, Math.sin(seconds * 2.1)) ** 2 * (0.6 + 0.4 * Math.sin(seconds * 17));
  }
}

function createTrack(options?: TrackOptions): Track {
  const track = new Track('track', new EventBus(), options);
  track.setClip(new Clip(source, { offsetMs: 300 }));
  return track;
}

/** Everything that changes the sound, and keeps changing it where the chunks join. */
function createTrackWithEverything(compressor?: Record<string, number>): Track {
  const track = createTrack({ volume: 0.8, pan: 0.2 });
  track.addEffect('eq', { low: 9, mid: -6, high: 4 });
  track.addEffect('compressor', { threshold: -30, ratio: 8, ...compressor });
  track.setFadeIn(12000, 's-curve');
  track.setFadeOut(20000, 'exponential');
  track.volumeAutomationPoints.setInterpolation('smooth');
  for (const [timeMs, value] of [
    [2000, 1],
    [11000, 0.3],
    [25000, 1.4],
  ]) {
    track.addVolumePoint(timeMs, value);
    track.addPanPoint(timeMs, value - 1);
  }
  return track;
}

async function renderInChunks(tracks: Track[], range: TimeRange): Promise<AudioBuffer> {
  const mixdown = await createMixdown(tracks, range, {
    mixSampleRate: SAMPLE_RATE,
    sampleRate: SAMPLE_RATE,
  });
  return joinChunks(mixdown);
}

async function joinChunks(mixdown: Mixdown): Promise<AudioBuffer> {
  const { length, channels, sampleRate } = mixdown;
  const result = new AudioBuffer({ length, sampleRate, numberOfChannels: channels });
  let position = 0;
  for await (const chunk of mixdown.chunks) {
    for (let ch = 0; ch < channels; ch++) {
      result.copyToChannel(chunk.getChannelData(ch), ch, position);
    }
    position += chunk.length;
  }
  return result;
}

async function renderAtOnce(tracks: Track[], range: TimeRange): Promise<AudioBuffer> {
  await measureCompressor();
  const prepared = prepareTracks(tracks, { range }, { sampleRate: SAMPLE_RATE });
  const startTime = getLeadSeconds(prepared, SAMPLE_RATE);
  const lead = Math.round(startTime * SAMPLE_RATE);
  const length = Math.round(((range.endMs - range.startMs) / 1000) * SAMPLE_RATE);
  const context = new OfflineAudioContext(2, lead + length, SAMPLE_RATE);
  startTracks(
    prepared,
    context.destination,
    { range },
    { startTime, untilTime: startTime + SECONDS + 1 },
  );
  const rendered = await context.startRendering();
  const result = new AudioBuffer({ length, sampleRate: SAMPLE_RATE, numberOfChannels: 2 });
  for (const ch of [0, 1]) {
    result.copyToChannel(rendered.getChannelData(ch).subarray(lead), ch);
  }
  return result;
}

function expectSameAudio(actual: AudioBuffer, expected: AudioBuffer, tolerance: number): void {
  for (const ch of [0, 1]) {
    const difference = getLargestDifference(actual.getChannelData(ch), expected.getChannelData(ch));
    expect(difference).toBeLessThan(tolerance);
  }
}

describe('mixdown in chunks', () => {
  const range = { startMs: 0, endMs: SECONDS * 1000 + 300 };

  it.each<Record<string, number>>([
    {},
    { attack: 0.05, release: 1 },
    { attack: 0.5, release: 0.05 },
  ])('is the same as rendering it all at once, with a compressor with %o', async (params) => {
    const tracks = [createTrackWithEverything(params), createTrack({ volume: 0.1 })];

    const [chunked, continuous] = await Promise.all([
      renderInChunks(tracks, range),
      renderAtOnce(tracks, range),
    ]);

    expectSameAudio(chunked, continuous, 1e-5);
  });

  it('of a region sounds like that part of the whole mix', async () => {
    const tracks = [createTrackWithEverything()];
    const region = { startMs: 9000, endMs: 14000 };

    const [part, whole] = await Promise.all([
      renderInChunks(tracks, region),
      renderInChunks(tracks, range),
    ]);

    const expected = new AudioBuffer({
      length: part.length,
      sampleRate: SAMPLE_RATE,
      numberOfChannels: 2,
    });
    for (const ch of [0, 1]) {
      const samples = whole.getChannelData(ch).subarray(9 * SAMPLE_RATE, 14 * SAMPLE_RATE);
      expected.copyToChannel(samples, ch);
    }
    // The look-ahead of the compressor does not reach the audio after the region.
    const withoutEnd = (buffer: AudioBuffer) => buffer.getChannelData(0).subarray(0, -300);
    expect(getLargestDifference(withoutEnd(part), withoutEnd(expected))).toBeLessThan(1e-5);
  });

  it.each([48000, 22050])('keeps the tracks in time with effects at %i Hz', async (sampleRate) => {
    const mixOptions = { mixSampleRate: SAMPLE_RATE, sampleRate };
    const quiet = (effects: EffectType[]) => {
      const track = createTrack({ volume: 0.05 });
      track.addEffect('gain', { amount: 0.05 });
      for (const type of effects) track.addEffect(type);
      return track;
    };
    const [plain, processed] = await Promise.all(
      [quiet([]), quiet(['compressor', 'eq', 'compressor'])].map((track) =>
        createMixdown([track], range, mixOptions).then(joinChunks),
      ),
    );

    expectSameAudio(processed, plain, 1e-6);
  });
});
