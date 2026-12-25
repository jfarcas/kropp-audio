import type { TimeRange } from './types';

/** A stretch of the source audio, in samples. `endSample` is exclusive. */
export interface ClipSegment {
  readonly startSample: number;
  readonly endSample: number;
}

/**
 * Audio placed on a track. The source buffer is never modified: a clip is the ordered list of
 * source segments it keeps, and every edit returns another clip that shares the same source.
 */
export class Clip {
  readonly id: string;
  readonly segments: readonly ClipSegment[];
  readonly numberOfSamples: number;
  readonly sourceBuffer: AudioBuffer;
  private offsetMs: number;

  constructor(
    sourceBuffer: AudioBuffer,
    options?: { offsetMs?: number; id?: string; segments?: readonly ClipSegment[] },
  ) {
    this.sourceBuffer = sourceBuffer;
    this.offsetMs = options?.offsetMs ?? 0;
    this.id = options?.id ?? crypto.randomUUID();
    this.segments = options?.segments ?? [{ startSample: 0, endSample: sourceBuffer.length }];
    this.numberOfSamples = this.segments.reduce((sum, s) => sum + s.endSample - s.startSample, 0);
  }

  get durationMs(): number {
    return (this.numberOfSamples / this.sampleRate) * 1000;
  }

  get sampleRate(): number {
    return this.sourceBuffer.sampleRate;
  }

  get channels(): number {
    return this.sourceBuffer.numberOfChannels;
  }

  get isEmpty(): boolean {
    return this.numberOfSamples === 0;
  }

  /** Joins the segments on every call when the clip has cuts. Throws if the clip is empty. */
  getAudioBuffer(): AudioBuffer {
    const isUncut = this.segments.length === 1 && this.numberOfSamples === this.sourceBuffer.length;
    if (isUncut) return this.sourceBuffer;
    if (this.isEmpty) throw new Error('Clip is empty');

    const buffer = new AudioBuffer({
      length: this.numberOfSamples,
      sampleRate: this.sampleRate,
      numberOfChannels: this.channels,
    });
    for (let ch = 0; ch < this.channels; ch++) {
      const source = this.sourceBuffer.getChannelData(ch);
      let position = 0;
      for (const { startSample, endSample } of this.segments) {
        buffer.copyToChannel(source.subarray(startSample, endSample), ch, position);
        position += endSample - startSample;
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
    const kept: ClipSegment[] = [];
    let position = 0;
    for (const { startSample, endSample } of this.toSampleRanges(ranges)) {
      kept.push({ startSample: position, endSample: startSample });
      position = endSample;
    }
    kept.push({ startSample: position, endSample: this.numberOfSamples });
    return this.withSampleRanges(kept);
  }

  /** Converts to sorted, disjoint sample ranges within the clip. */
  private toSampleRanges(ranges: readonly TimeRange[]): ClipSegment[] {
    const toSample = (ms: number) =>
      Math.max(0, Math.min(Math.round((ms / 1000) * this.sampleRate), this.numberOfSamples));

    const sorted = ranges
      .map((r) => ({ startSample: toSample(r.startMs), endSample: toSample(r.endMs) }))
      .filter((r) => r.endSample > r.startSample)
      .sort((a, b) => a.startSample - b.startSample);

    const merged: ClipSegment[] = [];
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

  /** Maps sample ranges of this clip to segments of the source. */
  private withSampleRanges(ranges: readonly ClipSegment[]): Clip {
    const segments: ClipSegment[] = [];
    for (const range of ranges) {
      let position = 0;
      for (const segment of this.segments) {
        const toSource = segment.startSample - position;
        const startSample = Math.max(range.startSample + toSource, segment.startSample);
        const endSample = Math.min(range.endSample + toSource, segment.endSample);
        if (endSample > startSample) segments.push({ startSample, endSample });
        position += segment.endSample - segment.startSample;
      }
    }
    return new Clip(this.sourceBuffer, { offsetMs: this.offsetMs, segments });
  }
}
