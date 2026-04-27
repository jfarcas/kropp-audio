import type { TimeRange } from './types';

export interface CutRequest {
  trackId: string;
  regions: TimeRange[];
}

export interface CutResult {
  trackId: string;
  success: boolean;
  durationMs?: number;
  error?: string;
}

export interface MixRequest {
  tracks: Array<{
    trackId: string;
    offsetMs: number;
    volume: number;
    pan: number;
    muted: boolean;
  }>;
  durationMs: number;
}

export interface MixResult {
  success: boolean;
  durationMs?: number;
  error?: string;
}

export interface ExportRequest {
  format: 'wav';
  bitDepth: 16 | 24 | 32;
  sampleRate: number;
  mixdown: boolean;
  region?: TimeRange;
}

export interface ExportResult {
  blob: Blob;
  durationMs: number;
  sizeBytes: number;
}

export interface ProcessorCapabilities {
  formats: string[];
  maxFileSizeBytes: number;
  maxDurationMs: number;
  operations: string[];
}

export interface ProcessorAdapter {
  cut(request: CutRequest): Promise<CutResult>;
  mix(request: MixRequest): Promise<MixResult>;
  export(request: ExportRequest): Promise<ExportResult>;
  getCapabilities?(): Promise<ProcessorCapabilities>;
}
