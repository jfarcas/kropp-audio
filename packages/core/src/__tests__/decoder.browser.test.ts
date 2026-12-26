import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Decoder, UnsupportedFormatError } from '../decoder';
import { KroppAudioEngine } from '../engine';
import { encodeWAV } from '../wav';
import { createConstantAudioBuffer } from './browser-test-utils';

const createWAV = () =>
  encodeWAV(createConstantAudioBuffer({ length: 4410, sampleRate: 44100, value: 0.5 }));

const getError = (promise: Promise<unknown>) =>
  promise.then(
    () => undefined,
    (error: unknown) => error,
  );

describe('loading audio in a real browser', () => {
  let engine: KroppAudioEngine;

  beforeEach(() => {
    engine = new KroppAudioEngine();
  });

  afterEach(() => {
    engine.destroy();
    vi.restoreAllMocks();
  });

  describe('from a URL', () => {
    it.each([
      '/audio/a.wav',
      'audio/a.wav',
      '../a.wav?v=1.2',
      'https://example.com/a.wav#t=1',
    ])('accepts %s', async (url) => {
      const fetchAudio = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(createWAV()));

      const track = await engine.addTrackFromUrl(url);

      expect(fetchAudio).toHaveBeenCalledWith(url);
      expect(track.durationMs).toBeCloseTo(100, 5);
    });

    it('detects the format without the query or the fragment', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(createWAV()));
      const decoder = new Decoder();

      const { format } = await decoder.decodeUrl('/audio/a.wav?file=b.mp3#c.ogg');

      expect(format).toBe('wav');
      decoder.destroy();
    });

    it('rejects a file that is not audio', async () => {
      const error = await getError(engine.addTrackFromUrl('/src/decoder.ts'));

      expect(error).toBeInstanceOf(UnsupportedFormatError);
    });
  });

  describe('from a file', () => {
    it('decodes what the browser can open, whatever its extension is', async () => {
      const track = await engine.addTrackFromFile(new File([createWAV()], 'voice.xyz'));

      expect(track.durationMs).toBeCloseTo(100, 5);
    });

    it('rejects a file the browser cannot decode', async () => {
      const errors: Error[] = [];
      engine.on('decode:error', ({ error }) => errors.push(error));

      const error = await getError(engine.addTrackFromFile(new File(['not audio'], 'song.flac')));

      expect(error).toBeInstanceOf(UnsupportedFormatError);
      expect(error).toMatchObject({
        name: 'UnsupportedFormatError',
        format: 'flac',
        supportedFormats: ['wav', 'mp3', 'ogg'],
        cause: { name: 'EncodingError' },
      });
      expect(errors).toEqual([error]);
      expect(engine.getAllTracks()).toHaveLength(0);
    });

    it('does not report other failures as an unsupported format', async () => {
      const decoder = new Decoder();
      const buffer = await createWAV().arrayBuffer();
      structuredClone(buffer, { transfer: [buffer] });

      const context = new OfflineAudioContext(1, 1, 44100);
      const original = (await getError(context.decodeAudioData(buffer))) as Error;

      const error = await getError(decoder.decodeArrayBuffer(buffer));

      // The specification sets a DataCloneError, but Firefox gives a TypeError.
      expect(['DataCloneError', 'TypeError']).toContain(original.name);
      expect(error).toMatchObject({ name: original.name, message: original.message });
      decoder.destroy();
    });
  });
});
