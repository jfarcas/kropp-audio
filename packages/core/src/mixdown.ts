import {
  copyRange,
  getLeadSeconds,
  getMixWarmUpSeconds,
  type PreparedTrack,
  prepareTracks,
  startTracks,
} from './audio-graph';
import { Clip } from './clip';
import { BLOCK_SAMPLES } from './curve-follower';
import { measureCompressor } from './effect-nodes';
import type { Track } from './track';
import { isCentred } from './track-sound';
import type { TimeRange } from './types';
import { encodeWAV } from './wav';

/** Whole seconds, so that chunks start on exact samples at any sample rate. */
const CHUNK_SECONDS = 10;
/** Changing the sample rate alters the ends of the audio, so each chunk is rendered with more. */
const RESAMPLING_MARGIN_SECONDS = 1;

/** The mix of several tracks, rendered in consecutive chunks to not hold all of it in memory. */
export interface Mixdown {
  sampleRate: number;
  channels: number;
  /** In samples of each channel. */
  length: number;
  chunks: AsyncIterable<AudioBuffer>;
}

interface MixdownOptions {
  /** The one used to mix the tracks. */
  mixSampleRate: number;
  /** The one of the result. */
  sampleRate: number;
}

/** What is needed to render any part of the mix. */
interface Mix {
  tracks: PreparedTrack[];
  range: TimeRange;
  channels: number;
}

/**
 * Mixes a range of the timeline with the given tracks, even if they are muted. The result has one
 * channel if all of them are mono and centred, and two otherwise. Later changes in the tracks do
 * not affect it.
 */
export async function createMixdown(
  tracks: readonly Track[],
  { startMs, endMs }: TimeRange,
  { mixSampleRate, sampleRate }: MixdownOptions,
): Promise<Mixdown> {
  // Audio that starts between two samples may be interpolated, which alters it.
  const alignToSample = (ms: number) =>
    (Math.round((ms / 1000) * mixSampleRate) / mixSampleRate) * 1000;
  const range = { startMs: alignToSample(startMs), endMs: alignToSample(endMs) };

  const options = { sampleRate: mixSampleRate, ignoreMute: true };
  const prepared = prepareTracks(tracks, { range }, options);
  const mixedSamples = Math.round(((range.endMs - range.startMs) / 1000) * mixSampleRate);
  if (mixedSamples <= 0 || prepared.length === 0) {
    throw new Error('Export region contains no audio');
  }

  await measureCompressor();
  const mix: Mix = {
    tracks: await Promise.all(
      prepared.map(async (track) => ({
        ...track,
        clip: await resampleClip(track.clip, mixSampleRate),
        startMs: alignToSample(track.startMs),
        offsetMs: alignToSample(track.offsetMs),
      })),
    ),
    range,
    channels: prepared.every(({ clip, sound }) => clip.channels === 1 && isCentred(sound)) ? 1 : 2,
  };
  const length = Math.round((mixedSamples * sampleRate) / mixSampleRate);
  return {
    sampleRate,
    channels: mix.channels,
    length,
    chunks: renderChunks(mix, length, { mixSampleRate, sampleRate }),
  };
}

async function* renderChunks(
  mix: Mix,
  length: number,
  { mixSampleRate, sampleRate }: MixdownOptions,
): AsyncGenerator<AudioBuffer> {
  const marginSeconds = sampleRate === mixSampleRate ? 0 : RESAMPLING_MARGIN_SECONDS;

  for (let second = 0; second * sampleRate < length; second += CHUNK_SECONDS) {
    const chunkLength = Math.min(CHUNK_SECONDS * sampleRate, length - second * sampleRate);
    const fromSecond = Math.max(0, second - marginSeconds);
    const rendered = await renderMix(mix, mixSampleRate, {
      fromSecond,
      samples: Math.ceil(
        (second - fromSecond + chunkLength / sampleRate + marginSeconds) * mixSampleRate,
      ),
    });
    const resampled = await resample(rendered, sampleRate);
    yield copySamples(resampled, (second - fromSecond) * sampleRate, chunkLength);
  }
}

/**
 * Renders a part of the mix. After the end of the range there is silence. The effects first process
 * the audio before that part, which is discarded.
 */
async function renderMix(
  { tracks, range, channels }: Mix,
  sampleRate: number,
  { fromSecond, samples }: { fromSecond: number; samples: number },
): Promise<AudioBuffer> {
  const fromSample = Math.round((range.startMs / 1000 + fromSecond) * sampleRate);
  const warmUpSamples = getMixWarmUpSeconds(tracks) * sampleRate;
  // In whole blocks of the timeline, because a compressor only changes from one to the next.
  const firstBlock = Math.max(0, Math.floor((fromSample - warmUpSamples) / BLOCK_SAMPLES));
  const firstSample = warmUpSamples === 0 ? fromSample : firstBlock * BLOCK_SAMPLES;
  const startTime = getLeadSeconds(tracks, sampleRate);
  const discarded = Math.round(startTime * sampleRate) + fromSample - firstSample;

  const startMs = (firstSample / sampleRate) * 1000;
  // With a later end, the compressors can look ahead.
  const endMs = startMs + ((discarded + samples) / sampleRate) * 1000;
  const part = { startMs, endMs: Math.min(range.endMs, endMs) };

  const context = new OfflineAudioContext(channels, discarded + samples, sampleRate);
  // Rendering takes longer with each source, so the segments of each track are joined into one.
  const sounding = tracks
    .filter((track) => track.startMs < part.endMs && track.endMs > part.startMs)
    .map((track) => ({ ...track, ...part, clip: copyRange(track.clip, part, track.startMs) }));
  const untilTime = context.length / sampleRate;
  startTracks(sounding, context.destination, { range: part }, { startTime, untilTime });
  return copySamples(await context.startRendering(), discarded, samples);
}

async function resampleClip(clip: Clip, sampleRate: number): Promise<Clip> {
  if (clip.sampleRate === sampleRate) return clip;
  return new Clip(await resample(clip.getAudioBuffer(), sampleRate));
}

/**
 * Decoding filters the audio when it changes its rate. A source node in a context with another rate
 * only interpolates in Chrome, which adds false tones and dulls the high ones.
 */
async function resample(buffer: AudioBuffer, sampleRate: number): Promise<AudioBuffer> {
  if (buffer.sampleRate === sampleRate) return buffer;

  const context = new OfflineAudioContext(1, 1, sampleRate);
  return context.decodeAudioData(await encodeWAV(buffer, 32).arrayBuffer());
}

function copySamples(buffer: AudioBuffer, start: number, length: number): AudioBuffer {
  if (start === 0 && length === buffer.length) return buffer;

  const { sampleRate, numberOfChannels } = buffer;
  const copy = new AudioBuffer({ length, sampleRate, numberOfChannels });
  for (let ch = 0; ch < numberOfChannels; ch++) {
    copy.copyToChannel(buffer.getChannelData(ch).subarray(start, start + length), ch);
  }
  return copy;
}
