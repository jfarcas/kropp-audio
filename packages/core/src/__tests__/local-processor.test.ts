import { describe, expect, it } from 'vitest';
import { LocalProcessor } from '../local-processor';
import { encodeWAV, encodeWAVHeader } from '../wav';

function createMockAudioBuffer(channels = 1, length = 44100, sampleRate = 44100): AudioBuffer {
  const channelData: Float32Array[] = [];
  for (let ch = 0; ch < channels; ch++) {
    const data = new Float32Array(length);
    for (let i = 0; i < length; i++) {
      data[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.5;
    }
    channelData.push(data);
  }

  return {
    length,
    sampleRate,
    numberOfChannels: channels,
    duration: length / sampleRate,
    getChannelData: (ch: number) => channelData[ch],
    copyFromChannel: () => {},
    copyToChannel: () => {},
  } as AudioBuffer;
}

describe('LocalProcessor', () => {
  it('should return capabilities', async () => {
    const processor = new LocalProcessor();
    const caps = await processor.getCapabilities();
    expect(caps.formats).toContain('wav');
    expect(caps.operations).toContain('cut');
    expect(caps.operations).toContain('mix');
    expect(caps.operations).toContain('export');
  });

  it('should cut with regions', async () => {
    const processor = new LocalProcessor();
    const result = await processor.cut({
      trackId: 't1',
      regions: [{ startMs: 1000, endMs: 2000 }],
    });
    expect(result.success).toBe(true);
    expect(result.trackId).toBe('t1');
  });

  it('should fail cut with no regions', async () => {
    const processor = new LocalProcessor();
    const result = await processor.cut({
      trackId: 't1',
      regions: [],
    });
    expect(result.success).toBe(false);
  });

  it('should mix', async () => {
    const processor = new LocalProcessor();
    const result = await processor.mix({
      tracks: [{ trackId: 't1', offsetMs: 0, volume: 1, pan: 0, muted: false }],
      durationMs: 5000,
    });
    expect(result.success).toBe(true);
  });
});

describe('encodeWAV', () => {
  it('should produce a valid WAV blob (16-bit)', () => {
    const buffer = createMockAudioBuffer(1, 1000, 44100);
    const blob = encodeWAV(buffer, 16);
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBe(44 + 1000 * 2);
    expect(blob.type).toBe('audio/wav');
  });

  it('should produce a valid WAV blob (24-bit)', () => {
    const buffer = createMockAudioBuffer(1, 1000, 44100);
    const blob = encodeWAV(buffer, 24);
    expect(blob.size).toBe(44 + 1000 * 3);
  });

  it('should produce a valid WAV blob (32-bit float)', () => {
    const buffer = createMockAudioBuffer(1, 1000, 44100);
    const blob = encodeWAV(buffer, 32);
    expect(blob.size).toBe(44 + 1000 * 4);
  });

  it('should write correct WAV header', async () => {
    const buffer = createMockAudioBuffer(1, 100, 44100);
    const blob = encodeWAV(buffer, 16);
    const arr = new Uint8Array(await blob.arrayBuffer());

    const riff = String.fromCharCode(arr[0], arr[1], arr[2], arr[3]);
    expect(riff).toBe('RIFF');

    const wave = String.fromCharCode(arr[8], arr[9], arr[10], arr[11]);
    expect(wave).toBe('WAVE');

    const fmt = String.fromCharCode(arr[12], arr[13], arr[14], arr[15]);
    expect(fmt).toBe('fmt ');

    const data = String.fromCharCode(arr[36], arr[37], arr[38], arr[39]);
    expect(data).toBe('data');
  });

  it('should handle stereo', () => {
    const buffer = createMockAudioBuffer(2, 1000, 44100);
    const blob = encodeWAV(buffer, 16);
    expect(blob.size).toBe(44 + 1000 * 2 * 2);
  });

  it('should set correct format code for 16-bit PCM', async () => {
    const buffer = createMockAudioBuffer(1, 100, 44100);
    const blob = encodeWAV(buffer, 16);
    const arr = new Uint8Array(await blob.arrayBuffer());
    const view = new DataView(arr.buffer);
    expect(view.getUint16(20, true)).toBe(0x0001);
  });

  it('should set correct format code for 32-bit float', async () => {
    const buffer = createMockAudioBuffer(1, 100, 44100);
    const blob = encodeWAV(buffer, 32);
    const arr = new Uint8Array(await blob.arrayBuffer());
    const view = new DataView(arr.buffer);
    expect(view.getUint16(20, true)).toBe(0x0003);
  });

  it('rejects audio that does not fit in the size field of the header', () => {
    const format = { sampleRate: 48000, channels: 2, bitDepth: 32 } as const;
    const longest = Math.floor((0xffffffff - 36) / 8);

    expect(() => encodeWAVHeader({ ...format, length: longest })).not.toThrow();
    expect(() => encodeWAVHeader({ ...format, length: longest + 1 })).toThrow('4 GB');
  });
});
