import { type ClipSource, getDecodedAudio, MediaAudio, NotDecodedError } from './media-audio';
import { mergeIntervals } from './merge-intervals';
import { getSegmentSamples } from './segment-samples';
import type { TimeRange } from './types';

/** A stretch of audio, in samples. `endSample` is exclusive. */
export interface SampleRange {
  readonly startSample: number;
  readonly endSample: number;
}

/** A stretch of the source audio. */
export interface ClipSegment extends SampleRange {
  readonly source: ClipSource;
  /** Sample of the original audio where the source starts. It is not 0 only in joined clips. */
  readonly sourceOffset: number;
}

/**
 * Audio placed on a track. The source audio is never modified: a clip is the ordered list of
 * source segments it keeps, and every edit returns another clip that shares the same sources.
 */
export class Clip {
  readonly id: string;
  readonly segments: readonly ClipSegment[];
  readonly numberOfSamples: number;
  /** The first one of a joined clip. Each segment has its own. */
  private readonly source: ClipSource;
  /** Length of the audio before any cut, with all the sources of a joined clip. */
  readonly originalNumberOfSamples: number;
  private offsetMs: number;

  constructor(
    source: ClipSource,
    options?: {
      offsetMs?: number;
      id?: string;
      /** Without `source`, they belong to the source of the clip. */
      segments?: readonly (SampleRange & Partial<ClipSegment>)[];
      /** The length of the source by default. */
      originalNumberOfSamples?: number;
    },
  ) {
    this.source = source;
    this.originalNumberOfSamples = options?.originalNumberOfSamples ?? source.length;
    this.offsetMs = options?.offsetMs ?? 0;
    this.id = options?.id ?? crypto.randomUUID();
    const segments = options?.segments ?? [{ startSample: 0, endSample: source.length }];
    this.segments = segments.map((segment) => ({
      source,
      sourceOffset: 0,
      ...segment,
    }));
    this.numberOfSamples = this.segments.reduce((sum, s) => sum + s.endSample - s.startSample, 0);
  }

  /** Places the clips one after another, at the offset of the first one. Does not copy their audio. */
  static join(clips: readonly Clip[]): Clip {
    const [first] = clips;
    if (!first) throw new Error('No clips to join');
    if (clips.some((clip) => clip.sampleRate !== first.sampleRate)) {
      throw new Error('Clips with different sample rates cannot be joined');
    }
    if (clips.length > 1 && clips.some((clip) => clip.media)) throw new NotDecodedError('joining');
    let originalNumberOfSamples = 0;
    const segments: ClipSegment[] = [];
    for (const clip of clips) {
      for (const segment of clip.segments) {
        const sourceOffset = originalNumberOfSamples + segment.sourceOffset;
        segments.push({ ...segment, sourceOffset });
      }
      originalNumberOfSamples += clip.originalNumberOfSamples;
    }
    return new Clip(first.source, {
      offsetMs: first.offsetMs,
      segments,
      originalNumberOfSamples,
    });
  }

  /** The first source of a joined clip. Throws if the audio is not decoded. */
  get sourceBuffer(): AudioBuffer {
    return getDecodedAudio(this.source);
  }

  /** The audio when it is not decoded, or null when it is. */
  get media(): MediaAudio | null {
    return this.source instanceof MediaAudio ? this.source : null;
  }

  get durationMs(): number {
    return (this.numberOfSamples / this.sampleRate) * 1000;
  }

  /** Duration of the audio before any cut, with all the sources of a joined clip. */
  get originalDurationMs(): number {
    return (this.originalNumberOfSamples / this.sampleRate) * 1000;
  }

  get sampleRate(): number {
    return this.source.sampleRate;
  }

  get channels(): number {
    return this.segments.reduce(
      (max, { source }) => Math.max(max, source.numberOfChannels),
      this.source.numberOfChannels,
    );
  }

  get isEmpty(): boolean {
    return this.numberOfSamples === 0;
  }

  /**
   * Joins the segments on every call when the clip has more than one. Throws if the clip is empty or
   * its audio is not decoded.
   */
  getAudioBuffer(): AudioBuffer {
    if (this.isEmpty) throw new Error('Clip is empty');
    const source = getDecodedAudio(this.segments[0].source);
    const isUncut = this.segments.length === 1 && this.numberOfSamples === source.length;
    if (isUncut) return source;

    const buffer = new AudioBuffer({
      length: this.numberOfSamples,
      sampleRate: this.sampleRate,
      numberOfChannels: this.channels,
    });
    for (let ch = 0; ch < this.channels; ch++) {
      let position = 0;
      for (const segment of this.segments) {
        buffer.copyToChannel(getSegmentSamples(segment, ch), ch, position);
        position += segment.endSample - segment.startSample;
      }
    }
    return buffer;
  }

  /** What the clip keeps, in playback order and in time of the original audio. */
  getOriginalRanges(): TimeRange[] {
    const ranges: { start: number; end: number }[] = [];
    for (const { sourceOffset, startSample, endSample } of this.segments) {
      const start = sourceOffset + startSample;
      const end = sourceOffset + endSample;
      const last = ranges.at(-1);
      if (last?.end === start) last.end = end;
      else ranges.push({ start, end });
    }
    const toMs = (sample: number) => (sample / this.sampleRate) * 1000;
    return ranges.map(({ start, end }) => ({ startMs: toMs(start), endMs: toMs(end) }));
  }

  getOffsetMs(): number {
    return this.offsetMs;
  }

  /** For a clip that is already on a track, use `Track.setOffset` so the timeline is updated. */
  setOffsetMs(ms: number): void {
    this.offsetMs = ms;
  }

  /** Ranges are in clip time. Overlapping ranges count once and are limited to the clip. */
  keepRanges(ranges: readonly TimeRange[]): Clip {
    return this.withSampleRanges(this.toSampleRanges(ranges));
  }

  /** Ranges are in clip time. Overlapping ranges count once and are limited to the clip. */
  removeRanges(ranges: readonly TimeRange[]): Clip {
    const kept: SampleRange[] = [];
    let position = 0;
    for (const { startSample, endSample } of this.toSampleRanges(ranges)) {
      kept.push({ startSample: position, endSample: startSample });
      position = endSample;
    }
    kept.push({ startSample: position, endSample: this.numberOfSamples });
    return this.withSampleRanges(kept);
  }

  /** Converts to sorted, disjoint sample ranges within the clip. */
  private toSampleRanges(ranges: readonly TimeRange[]): SampleRange[] {
    const toSample = (ms: number) =>
      Math.max(0, Math.min(Math.round((ms / 1000) * this.sampleRate), this.numberOfSamples));

    return mergeIntervals(ranges.map((r) => [toSample(r.startMs), toSample(r.endMs)])).map(
      ([startSample, endSample]) => ({ startSample, endSample }),
    );
  }

  /** Maps sample ranges of this clip to segments of its sources. */
  private withSampleRanges(ranges: readonly SampleRange[]): Clip {
    const segments: ClipSegment[] = [];
    for (const range of ranges) {
      let position = 0;
      for (const segment of this.segments) {
        const toSource = segment.startSample - position;
        const startSample = Math.max(range.startSample + toSource, segment.startSample);
        const endSample = Math.min(range.endSample + toSource, segment.endSample);
        if (endSample > startSample) {
          segments.push({ ...segment, startSample, endSample });
        }
        position += segment.endSample - segment.startSample;
      }
    }
    return new Clip(this.source, {
      offsetMs: this.offsetMs,
      segments,
      originalNumberOfSamples: this.originalNumberOfSamples,
    });
  }
}
