export interface TimeRange {
  startMs: number;
  endMs: number;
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
  channels?: number;
  autoCreateAudioContext?: boolean;
  maxUndoLevels?: number;
  crossfadeDurationMs?: number;
  peakCacheSize?: number;
  processor?: import('./processor').ProcessorAdapter;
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
  /** Repeats the selection until playback is stopped. */
  loop?: boolean;
}

export interface ExportOptions {
  bitDepth?: 16 | 24 | 32;
  sampleRate?: number;
  format?: 'wav';
  mixdown?: boolean;
  region?: TimeRange;
}
