import { getSegmentSamples } from './segment-samples';
import type { TimeRange } from './types';

/** A stretch of audio, in samples. `endSample` is exclusive. */
export interface SampleRange {
  readonly startSample: number;
  readonly endSample: number;
}

/** A stretch of the source audio. */
export interface ClipSegment extends SampleRange {
  readonly source: AudioBuffer;
}

/**
 * Audio placed on a track. The source audio is never modified: a clip is the ordered list of
 * source segments it keeps, and every edit returns another clip that shares the same sources.
 */
export class Clip {
  readonly id: string;
  readonly segments: readonly ClipSegment[];
  readonly numberOfSamples: number;
  /** The first source of a joined clip. Each segment has its own `source`. */
  readonly sourceBuffer: AudioBuffer;
  private offsetMs: number;

  constructor(
    sourceBuffer: AudioBuffer,
    options?: {
      offsetMs?: number;
      id?: string;
      /** Without `source`, they belong to `sourceBuffer`. */
      segments?: readonly (SampleRange & Partial<ClipSegment>)[];
    },
  ) {
    this.sourceBuffer = sourceBuffer;
    this.offsetMs = options?.offsetMs ?? 0;
    this.id = options?.id ?? crypto.randomUUID();
    const segments = options?.segments ?? [{ startSample: 0, endSample: sourceBuffer.length }];
    this.segments = segments.map((segment) => ({ source: sourceBuffer, ...segment }));
    this.numberOfSamples = this.segments.reduce((sum, s) => sum + s.endSample - s.startSample, 0);
  }

  /** Places the clips one after another, at the offset of the first one. Does not copy their audio. */
  static join(clips: readonly Clip[]): Clip {
    const [first] = clips;
    if (!first) throw new Error('No clips to join');
    if (clips.some((clip) => clip.sampleRate !== first.sampleRate)) {
      throw new Error('Clips with different sample rates cannot be joined');
    }
    return new Clip(first.sourceBuffer, {
      offsetMs: first.offsetMs,
      segments: clips.flatMap((clip) => clip.segments),
    });
  }

  get durationMs(): number {
    return (this.numberOfSamples / this.sampleRate) * 1000;
  }

  get sampleRate(): number {
    return this.sourceBuffer.sampleRate;
  }

  get channels(): number {
    return this.segments.reduce(
      (max, { source }) => Math.max(max, source.numberOfChannels),
      this.sourceBuffer.numberOfChannels,
    );
  }

  get isEmpty(): boolean {
    return this.numberOfSamples === 0;
  }

  /** Joins the segments on every call when the clip has more than one. Throws if the clip is empty. */
  getAudioBuffer(): AudioBuffer {
    if (this.isEmpty) throw new Error('Clip is empty');
    const [{ source }] = this.segments;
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

    const sorted = ranges
      .map((r) => ({ startSample: toSample(r.startMs), endSample: toSample(r.endMs) }))
      .filter((r) => r.endSample > r.startSample)
      .sort((a, b) => a.startSample - b.startSample);

    const merged: SampleRange[] = [];
    for (const range of sorted) {
      const last = merged.at(-1);
      if (last && range.startSample <= last.endSample) {
        merged[merged.length - 1] = {
          startSample: last.startSample,
          endSample: Math.max(last.endSample, range.endSample),
        };
      } else {
        merged.push(range);
      }
    }
    return merged;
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
          segments.push({ source: segment.source, startSample, endSample });
        }
        position += segment.endSample - segment.startSample;
      }
    }
    return new Clip(this.sourceBuffer, { offsetMs: this.offsetMs, segments });
  }
}
