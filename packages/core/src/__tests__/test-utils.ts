export function createMockAudioBuffer(options: {
  length?: number;
  sampleRate?: number;
  channels?: number;
  fill?: number;
}): AudioBuffer {
  const { length = 44100, sampleRate = 44100, channels = 1, fill = 0 } = options;
  const channelData: Float32Array[] = [];
  for (let i = 0; i < channels; i++) {
    const data = new Float32Array(length);
    if (fill !== 0) data.fill(fill);
    channelData.push(data);
  }

  return {
    length,
    sampleRate,
    numberOfChannels: channels,
    duration: length / sampleRate,
    getChannelData: (ch: number) => channelData[ch],
    copyFromChannel: (dest: Float32Array, ch: number, start?: number) => {
      dest.set(channelData[ch].subarray(start ?? 0, (start ?? 0) + dest.length));
    },
    copyToChannel: (source: Float32Array, ch: number, start?: number) => {
      channelData[ch].set(source, start ?? 0);
    },
  } as AudioBuffer;
}

export function createSineMockAudioBuffer(
  frequency: number,
  length = 44100,
  sampleRate = 44100,
  channels = 1,
): AudioBuffer {
  const channelData: Float32Array[] = [];
  for (let ch = 0; ch < channels; ch++) {
    const data = new Float32Array(length);
    for (let i = 0; i < length; i++) {
      data[i] = Math.sin((2 * Math.PI * frequency * i) / sampleRate);
    }
    channelData.push(data);
  }

  return {
    length,
    sampleRate,
    numberOfChannels: channels,
    duration: length / sampleRate,
    getChannelData: (ch: number) => channelData[ch],
    copyFromChannel: (dest: Float32Array, ch: number, start?: number) => {
      dest.set(channelData[ch].subarray(start ?? 0, (start ?? 0) + dest.length));
    },
    copyToChannel: (source: Float32Array, ch: number, start?: number) => {
      channelData[ch].set(source, start ?? 0);
    },
  } as AudioBuffer;
}
