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

export function createToneAudioBuffer(options: {
  length: number;
  sampleRate: number;
  frequency: number;
  amplitude?: number;
}): AudioBuffer {
  const { frequency, sampleRate, amplitude = 1 } = options;
  return createFilledAudioBuffer(
    options,
    (i) => amplitude * Math.sin((2 * Math.PI * frequency * i) / sampleRate),
  );
}

/** Contains all the frequencies. It is the same in every call. */
export function createNoiseAudioBuffer(options: {
  length: number;
  sampleRate: number;
  channels?: number;
  amplitude?: number;
}): AudioBuffer {
  const { amplitude = 1 } = options;
  let state = 1;
  return createFilledAudioBuffer(options, () => {
    state = (state * 48271) % 2147483647;
    return amplitude * ((state / 2147483647) * 2 - 1);
  });
}

/** Average level in dB. */
export function getLevel(samples: Float32Array): number {
  const power = samples.reduce((sum, v) => sum + v * v, 0) / samples.length;
  return 10 * Math.log10(power);
}

export function getLargestDifference(actual: Float32Array, expected: Float32Array): number {
  if (actual.length !== expected.length) {
    throw new Error(`${actual.length} samples instead of ${expected.length}`);
  }
  return actual.reduce((max, v, i) => Math.max(max, Math.abs(v - expected[i])), 0);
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

export async function readStereoFloatWAV(blob: Blob): Promise<[Float32Array, Float32Array]> {
  const { samples } = await readMonoFloatWAV(blob);
  return [samples.filter((_, i) => i % 2 === 0), samples.filter((_, i) => i % 2 === 1)];
}

export async function readNumberOfChannels(blob: Blob): Promise<number> {
  return new DataView(await blob.arrayBuffer()).getUint16(22, true);
}
