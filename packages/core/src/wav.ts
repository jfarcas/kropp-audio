export type BitDepth = 16 | 24 | 32;

export interface WAVFormat {
  sampleRate: number;
  channels: number;
  /** In samples of each channel. */
  length: number;
  bitDepth: BitDepth;
}

const HEADER_BYTES = 44;
/** The header stores the size of the file, without its first 8 bytes, in 32 bits. */
const MAX_FILE_BYTES = 0xffffffff + 8;

export function encodeWAV(audioBuffer: AudioBuffer, bitDepth: BitDepth = 16): Blob {
  const { sampleRate, numberOfChannels: channels, length } = audioBuffer;
  const header = encodeWAVHeader({ sampleRate, channels, length, bitDepth });
  return createWAV([header, encodeWAVSamples(audioBuffer, bitDepth)]);
}

/** Joins the header and the samples, which can come in several parts. */
export function createWAV(parts: BlobPart[]): Blob {
  return new Blob(parts, { type: 'audio/wav' });
}

export function encodeWAVHeader({
  sampleRate,
  channels,
  length,
  bitDepth,
}: WAVFormat): ArrayBuffer {
  const format = bitDepth === 32 ? 0x0003 : 0x0001;
  const blockAlign = channels * (bitDepth / 8);
  const dataSize = length * blockAlign;
  if (HEADER_BYTES + dataSize > MAX_FILE_BYTES) {
    throw new Error('The audio does not fit in a WAV file, which is limited to 4 GB');
  }

  const buffer = new ArrayBuffer(HEADER_BYTES);
  const view = new DataView(buffer);

  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(view, 8, 'WAVE');
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, format, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);
  writeString(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  return buffer;
}

export function encodeWAVSamples(audioBuffer: AudioBuffer, bitDepth: BitDepth): ArrayBuffer {
  const { numberOfChannels: numChannels, length: numSamples } = audioBuffer;
  const buffer = new ArrayBuffer(numSamples * numChannels * (bitDepth / 8));
  const view = new DataView(buffer);

  const channelData: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channelData.push(audioBuffer.getChannelData(ch));
  }

  let offset = 0;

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
  } else {
    for (let i = 0; i < numSamples; i++) {
      for (let ch = 0; ch < numChannels; ch++) {
        view.setFloat32(offset, channelData[ch][i], true);
        offset += 4;
      }
    }
  }

  return buffer;
}

function writeString(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}
