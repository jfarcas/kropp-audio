import { describe, expect, it } from 'vitest';
import { Decoder } from '../decoder';

describe('Decoder', () => {
  describe('detectFormat', () => {
    it('should detect wav', () => {
      const file = new File([], 'test.wav', { type: 'audio/wav' });
      expect(Decoder.detectFormat(file)).toBe('wav');
    });

    it('should detect mp3', () => {
      const file = new File([], 'song.MP3', { type: 'audio/mpeg' });
      expect(Decoder.detectFormat(file)).toBe('mp3');
    });

    it('should detect ogg', () => {
      const file = new File([], 'audio.ogg', { type: 'audio/ogg' });
      expect(Decoder.detectFormat(file)).toBe('ogg');
    });

    it('should detect flac', () => {
      const file = new File([], 'lossless.flac');
      expect(Decoder.detectFormat(file)).toBe('flac');
    });

    it('should detect aac', () => {
      const file = new File([], 'audio.aac');
      expect(Decoder.detectFormat(file)).toBe('aac');
    });

    it('should detect m4a', () => {
      const file = new File([], 'audio.m4a');
      expect(Decoder.detectFormat(file)).toBe('aac');
    });

    it('should detect webm', () => {
      const file = new File([], 'audio.webm');
      expect(Decoder.detectFormat(file)).toBe('webm');
    });

    it('should return unknown for unknown formats', () => {
      const file = new File([], 'audio.xyz');
      expect(Decoder.detectFormat(file)).toBe('unknown');
    });
  });

  describe('isSupportedFormat', () => {
    it('should support wav', () => {
      expect(Decoder.isSupportedFormat(new File([], 'a.wav'))).toBe(true);
    });

    it('should support mp3', () => {
      expect(Decoder.isSupportedFormat(new File([], 'a.mp3'))).toBe(true);
    });

    it('should support ogg', () => {
      expect(Decoder.isSupportedFormat(new File([], 'a.ogg'))).toBe(true);
    });

    it('should not support flac', () => {
      expect(Decoder.isSupportedFormat(new File([], 'a.flac'))).toBe(false);
    });

    it('should not support unknown', () => {
      expect(Decoder.isSupportedFormat(new File([], 'a.xyz'))).toBe(false);
    });
  });

  describe('getSupportedFormats', () => {
    it('should return wav, mp3, ogg', () => {
      expect(Decoder.getSupportedFormats()).toEqual(['wav', 'mp3', 'ogg']);
    });
  });
});
