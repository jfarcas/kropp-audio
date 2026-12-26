import type { Clip, ClipSegment } from './clip';
import { getDecodedAudio } from './media-audio';

const BLOCK_SAMPLES = 4096;

/** The peak of each block of a source, which edits do not change. */
const blockPeaks = new WeakMap<AudioBuffer, Float32Array>();

/** The highest level of the audio of a clip. Only goes through all of it the first time. */
export function getPeakLevel({ segments }: Clip): number {
  return segments.reduce((max, segment) => Math.max(max, getSegmentPeak(segment)), 0);
}

function getSegmentPeak({ startSample, endSample, ...segment }: ClipSegment): number {
  const source = getDecodedAudio(segment.source);
  const firstBlock = Math.ceil(startSample / BLOCK_SAMPLES);
  const lastBlock = Math.floor(endSample / BLOCK_SAMPLES);
  if (lastBlock <= firstBlock) return measurePeak(source, startSample, endSample);

  return Math.max(
    measurePeak(source, startSample, firstBlock * BLOCK_SAMPLES),
    getPeak(getBlockPeaks(source).subarray(firstBlock, lastBlock)),
    measurePeak(source, lastBlock * BLOCK_SAMPLES, endSample),
  );
}

function getBlockPeaks(source: AudioBuffer): Float32Array {
  const known = blockPeaks.get(source);
  if (known) return known;

  const peaks = Float32Array.from({ length: Math.floor(source.length / BLOCK_SAMPLES) }, (_, i) =>
    measurePeak(source, i * BLOCK_SAMPLES, (i + 1) * BLOCK_SAMPLES),
  );
  blockPeaks.set(source, peaks);
  return peaks;
}

function measurePeak(source: AudioBuffer, startSample: number, endSample: number): number {
  let peak = 0;
  for (let ch = 0; ch < source.numberOfChannels; ch++) {
    peak = Math.max(peak, getPeak(source.getChannelData(ch).subarray(startSample, endSample)));
  }
  return peak;
}

function getPeak(samples: Float32Array): number {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
  return peak;
}
