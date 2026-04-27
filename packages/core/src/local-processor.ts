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

export function encodeWAV(audioBuffer: AudioBuffer, bitDepth: 16 | 24 | 32 = 16): Blob {
  const numChannels = audioBuffer.numberOfChannels;
  const sampleRate = audioBuffer.sampleRate;
  const format = bitDepth === 32 ? 0x0003 : 0x0001;
  const bytesPerSample = bitDepth / 8;
  const blockAlign = numChannels * bytesPerSample;
  const numSamples = audioBuffer.length;
  const dataSize = numSamples * blockAlign;
  const headerSize = 44;

  const buffer = new ArrayBuffer(headerSize + dataSize);
  const view = new DataView(buffer);

  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(view, 8, 'WAVE');
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, format, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);
  writeString(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  const channelData: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channelData.push(audioBuffer.getChannelData(ch));
  }

  let offset = headerSize;

  if (bitDepth === 16) {
    for (let i = 0; i < numSamples; i++) {
      for (let ch = 0; ch < numChannels; ch++) {
        const sample = Math.max(-1, Math.min(1, channelData[ch][i]));
        const intSample = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
        view.setInt16(offset, intSample, true);
        offset += 2;
      }
    }
  } else if (bitDepth === 24) {
    for (let i = 0; i < numSamples; i++) {
      for (let ch = 0; ch < numChannels; ch++) {
        const sample = Math.max(-1, Math.min(1, channelData[ch][i]));
        const intSample = sample < 0 ? sample * 0x800000 : sample * 0x7fffff;
        const truncated = Math.trunc(intSample);
        view.setUint8(offset, truncated & 0xff);
        view.setUint8(offset + 1, (truncated >> 8) & 0xff);
        view.setUint8(offset + 2, (truncated >> 16) & 0xff);
        offset += 3;
      }
    }
  } else if (bitDepth === 32 && format === 0x0003) {
    for (let i = 0; i < numSamples; i++) {
      for (let ch = 0; ch < numChannels; ch++) {
        view.setFloat32(offset, channelData[ch][i], true);
        offset += 4;
      }
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function writeString(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}
