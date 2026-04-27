export interface JobRequest {
  idempotencyKey?: string;
  operation: 'cut' | 'mix' | 'export';
  assets: Array<{
    id: string;
    url: string;
    format: string;
  }>;
  timeline: {
    tracks: Array<{
      assetId: string;
      offsetMs: number;
      volume: number;
      pan: number;
      muted: boolean;
      regions: Array<{
        type: 'keep' | 'remove';
        startMs: number;
        endMs: number;
      }>;
    }>;
    durationMs: number;
  };
  output: {
    format: 'wav' | 'mp3' | 'ogg';
    bitDepth?: number;
    sampleRate?: number;
  };
}

export interface JobStatus {
  id: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  progress: number;
  error?: string;
}

export interface JobResult {
  url: string;
  format: string;
  sizeBytes: number;
  durationMs: number;
}

export interface BackendCapabilities {
  protocolVersion: string;
  formats: string[];
  maxFileSizeBytes: number;
  maxDurationMs: number;
  operations: string[];
}

export interface RemoteProcessorConfig {
  endpoint: string;
  apiKey?: string;
  pollIntervalMs?: number;
  timeoutMs?: number;
}
