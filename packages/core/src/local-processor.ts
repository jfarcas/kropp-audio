import type {
  CutRequest,
  CutResult,
  ExportRequest,
  ExportResult,
  MixRequest,
  MixResult,
  ProcessorAdapter,
  ProcessorCapabilities,
} from './processor';

export class LocalProcessor implements ProcessorAdapter {
  async cut(request: CutRequest): Promise<CutResult> {
    if (request.regions.length === 0) {
      return { trackId: request.trackId, success: false, error: 'No regions specified' };
    }
    return { trackId: request.trackId, success: true };
  }

  async mix(_request: MixRequest): Promise<MixResult> {
    return { success: true };
  }

  async export(_request: ExportRequest): Promise<ExportResult> {
    throw new Error(
      'LocalProcessor.export requires an AudioBuffer. Use the engine exportWAV method instead.',
    );
  }

  async getCapabilities(): Promise<ProcessorCapabilities> {
    return {
      formats: ['wav'],
      maxFileSizeBytes: Number.MAX_SAFE_INTEGER,
      maxDurationMs: Number.MAX_SAFE_INTEGER,
      operations: ['cut', 'mix', 'export'],
    };
  }
}
