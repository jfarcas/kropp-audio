import type { Fades, RangeFade } from './fade';

export interface TimeRange {
  startMs: number;
  endMs: number;
}

/** The cuts and fades of a track as plain data, to repeat them somewhere else. */
export interface AudioEdit {
  /** Duration of the original audio. */
  sourceDurationMs: number;
  /** What is kept, in playback order and in time of the original audio. `endMs` is exclusive. */
  segments: TimeRange[];
  /** They apply to the result, not to each segment. */
  fades: Fades;
  /**
   * The fades of parts of the result, in time of the result. They are multiplied where they overlap,
   * and with `fades`.
   */
  rangeFades: RangeFade[];
}

export type RegionType = 'selection' | 'marker' | 'loop';

export interface RegionData {
  id: string;
  type: RegionType;
  startMs: number;
  endMs: number;
  label?: string;
}

export interface ClipData {
  id: string;
  audioBuffer: AudioBuffer;
  offsetMs: number;
  loopStartMs?: number;
  loopEndMs?: number;
}

export interface TrackConfig {
  id: string;
  name: string;
  volume: number;
  pan: number;
  muted: boolean;
  solo: boolean;
  color?: string;
}

export interface KroppAudioEngineOptions {
  sampleRate?: number;
  autoCreateAudioContext?: boolean;
  maxUndoLevels?: number;
  peakCacheSize?: number;
}

export interface TrackOptions {
  name?: string;
  volume?: number;
  pan?: number;
  muted?: boolean;
  solo?: boolean;
  color?: string;
}

export interface PlaySelectionOptions {
  /** Track whose selection is played. Without it, the first one with a selection. */
  trackId?: string;
  /** Repeats the selection until playback is stopped. */
  loop?: boolean;
  /** Plays only the selected regions, one right after another. The other tracks also skip. */
  skipGaps?: boolean;
}

export interface ExportOptions {
  bitDepth?: 16 | 24 | 32;
  /** The one of the engine by default. */
  sampleRate?: number;
  format?: 'wav';
  /** Exports only this track, even if it is muted. Without it, all the audible tracks are mixed. */
  trackId?: string;
  /** With `false` and without `trackId`, exports only the first audible track. */
  mixdown?: boolean;
  /** Part of the timeline to export. */
  region?: TimeRange;
}
