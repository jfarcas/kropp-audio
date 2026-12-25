const WAV_HEADER_BYTES = 44;

function createFilledAudioBuffer(
  options: { length: number; sampleRate: number; channels?: number },
  sampleAt: (index: number, channel: number) => number,
): AudioBuffer {
  const { length, sampleRate, channels = 1 } = options;
  const buffer = new AudioBuffer({ length, sampleRate, numberOfChannels: channels });
  for (let ch = 0; ch < channels; ch++) {
    const samples = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      samples[i] = sampleAt(i, ch);
    }
  }
  return buffer;
}

export function createConstantAudioBuffer(options: {
  length: number;
  sampleRate: number;
  value?: number;
}): AudioBuffer {
  const { value = 1 } = options;
  return createFilledAudioBuffer(options, () => value);
}

/** Every sample has a different value, so a test can tell which part of the source it came from. */
export function createRampAudioBuffer(options: {
  length: number;
  sampleRate: number;
  channels?: number;
}): AudioBuffer {
  return createFilledAudioBuffer(options, (i, ch) => ((ch === 0 ? 1 : -1) * i) / options.length);
}

export interface FloatWAV {
  sampleRate: number;
  samples: Float32Array;
}

export async function readMonoFloatWAV(blob: Blob): Promise<FloatWAV> {
  const bytes = await blob.arrayBuffer();
  return {
    sampleRate: new DataView(bytes).getUint32(24, true),
    samples: new Float32Array(bytes, WAV_HEADER_BYTES),
  };
}
