export class Clip {
  readonly id: string;
  private audioBuffer: AudioBuffer;
  private offsetMs: number;

  constructor(audioBuffer: AudioBuffer, options?: { offsetMs?: number; id?: string }) {
    this.audioBuffer = audioBuffer;
    this.offsetMs = options?.offsetMs ?? 0;
    this.id = options?.id ?? crypto.randomUUID();
  }

  get durationMs(): number {
    return (this.audioBuffer.length / this.audioBuffer.sampleRate) * 1000;
  }

  get sampleRate(): number {
    return this.audioBuffer.sampleRate;
  }

  get channels(): number {
    return this.audioBuffer.numberOfChannels;
  }

  get numberOfSamples(): number {
    return this.audioBuffer.length;
  }

  getAudioBuffer(): AudioBuffer {
    return this.audioBuffer;
  }

  getOffsetMs(): number {
    return this.offsetMs;
  }

  setOffsetMs(ms: number): void {
    this.offsetMs = ms;
  }

  extractRegion(startMs: number, endMs: number): AudioBuffer {
    const sr = this.audioBuffer.sampleRate;
    const startSample = Math.floor((startMs / 1000) * sr);
    const endSample = Math.min(Math.floor((endMs / 1000) * sr), this.audioBuffer.length);
    const length = endSample - startSample;

    if (length <= 0) {
      throw new Error('Invalid region: start must be before end');
    }

    const newBuffer = createAudioBuffer(length, sr, this.audioBuffer.numberOfChannels);
    for (let ch = 0; ch < this.audioBuffer.numberOfChannels; ch++) {
      const source = this.audioBuffer.getChannelData(ch);
      const dest = newBuffer.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        dest[i] = source[startSample + i];
      }
    }
    return newBuffer;
  }

  removeRegion(startMs: number, endMs: number): [AudioBuffer, AudioBuffer] | null {
    const sr = this.audioBuffer.sampleRate;
    const startSample = Math.floor((startMs / 1000) * sr);
    const endSample = Math.min(Math.floor((endMs / 1000) * sr), this.audioBuffer.length);

    if (startSample >= this.audioBuffer.length || endSample <= 0) {
      return null;
    }

    const beforeLength = startSample;
    const afterLength = this.audioBuffer.length - endSample;

    if (beforeLength === 0 && afterLength === 0) {
      return null;
    }

    const channels = this.audioBuffer.numberOfChannels;

    const beforeBuffer = createAudioBuffer(beforeLength, sr, channels);
    const afterBuffer = createAudioBuffer(afterLength, sr, channels);

    for (let ch = 0; ch < channels; ch++) {
      const source = this.audioBuffer.getChannelData(ch);
      if (beforeLength > 0) {
        const dest = beforeBuffer.getChannelData(ch);
        for (let i = 0; i < beforeLength; i++) {
          dest[i] = source[i];
        }
      }
      if (afterLength > 0) {
        const dest = afterBuffer.getChannelData(ch);
        for (let i = 0; i < afterLength; i++) {
          dest[i] = source[endSample + i];
        }
      }
    }

    return [beforeBuffer, afterBuffer];
  }

  static concat(buffers: AudioBuffer[], sampleRate: number): AudioBuffer {
    if (buffers.length === 0) {
      throw new Error('Cannot concat zero buffers');
    }

    const channels = buffers[0].numberOfChannels;
    const totalLength = buffers.reduce((sum, b) => sum + b.length, 0);

    const result = createAudioBuffer(totalLength, sampleRate, channels);
    let offset = 0;

    for (const buf of buffers) {
      for (let ch = 0; ch < channels; ch++) {
        const source = buf.getChannelData(ch);
        const dest = result.getChannelData(ch);
        for (let i = 0; i < source.length; i++) {
          dest[offset + i] = source[i];
        }
      }
      offset += buf.length;
    }

    return result;
  }
}

function createAudioBuffer(length: number, sampleRate: number, channels: number): AudioBuffer {
  if (length === 0) {
    const channelData: Float32Array[] = [];
    for (let i = 0; i < channels; i++) {
      channelData.push(new Float32Array(0));
    }
    return {
      length: 0,
      sampleRate,
      numberOfChannels: channels,
      duration: 0,
      getChannelData: (ch: number) => channelData[ch],
      copyFromChannel: () => {},
      copyToChannel: () => {},
    } as AudioBuffer;
  }

  const channelData: Float32Array[] = [];
  for (let i = 0; i < channels; i++) {
    channelData.push(new Float32Array(length));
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
