import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UnsupportedFormatError } from '../decoder';
import { KroppAudioEngine } from '../engine';
import { encodeWAV } from '../wav';
import { createRampAudioBuffer, readMonoFloatWAV } from './browser-test-utils';

const SAMPLE_RATE = 8000;
const FILE_MS = 500;
const FILE_SAMPLES = (FILE_MS / 1000) * SAMPLE_RATE;

/** One recording saved in several consecutive files. */
const recording = createRampAudioBuffer({ length: 3 * FILE_SAMPLES, sampleRate: SAMPLE_RATE });
const samples = recording.getChannelData(0);

function createFiles(): File[] {
  return [0, 1, 2].map((index) => {
    const buffer = new AudioBuffer({ length: FILE_SAMPLES, sampleRate: SAMPLE_RATE });
    buffer.copyToChannel(samples.subarray(index * FILE_SAMPLES, (index + 1) * FILE_SAMPLES), 0);
    return new File([encodeWAV(buffer, 32)], `part-${index + 1}.wav`);
  });
}

describe('KroppAudioEngine.addTrackFromFiles', () => {
  let engine: KroppAudioEngine;

  beforeEach(() => {
    engine = new KroppAudioEngine({ sampleRate: SAMPLE_RATE });
  });

  afterEach(() => engine.destroy());

  async function exportSamples(): Promise<Float32Array> {
    return (await readMonoFloatWAV(await engine.exportWAV({ bitDepth: 32 }))).samples;
  }

  it('joins the files in one track, in the order they are given', async () => {
    const track = await engine.addTrackFromFiles(createFiles(), { name: '8:00' });

    expect(engine.getAllTracks()).toEqual([track]);
    expect(track.name).toBe('8:00');
    expect(track.durationMs).toBe(3 * FILE_MS);
    expect(await exportSamples()).toEqual(samples);
  });

  it('closes the gap of a cut that goes from one file to the next', async () => {
    const track = await engine.addTrackFromFiles(createFiles());

    track.setSelection(400, 1100);
    engine.cutSelections();

    const expected = [...samples.subarray(0, 3200), ...samples.subarray(8800)];
    expect(Array.from(await exportSamples())).toEqual(expected);

    engine.undo();
    expect(await exportSamples()).toEqual(samples);
  });

  it('describes the edit in the time of the whole recording when a file is cut out', async () => {
    const track = await engine.addTrackFromFiles(createFiles());

    track.setSelection(FILE_MS, 2 * FILE_MS);
    engine.cutSelections();

    expect(track.getEdit()).toMatchObject({
      sourceDurationMs: 3 * FILE_MS,
      segments: [
        { startMs: 0, endMs: FILE_MS },
        { startMs: 2 * FILE_MS, endMs: 3 * FILE_MS },
      ],
    });
  });

  it('adds the track in a single undo step', async () => {
    await engine.addTrackFromFiles(createFiles());

    engine.undo();

    expect(engine.getAllTracks()).toHaveLength(0);
  });

  it('reports the progress of all the files together', async () => {
    const percents: number[] = [];
    const completed = vi.fn();
    engine.on('decode:progress', ({ percent }) => percents.push(percent));
    engine.on('decode:complete', completed);

    const track = await engine.addTrackFromFiles(createFiles());

    expect(percents[0]).toBe(0);
    expect(percents.at(-1)).toBe(100);
    expect(percents).toEqual([...percents].sort((a, b) => a - b));
    expect(completed.mock.calls).toEqual([[{ trackId: track.id, duration: 1.5 }]]);
  });

  it('adds nothing when a file cannot be decoded, and tells which one', async () => {
    const [first, , third] = createFiles();
    const damaged = new File(['not audio'], 'part-2.wav');
    const errors: Error[] = [];
    engine.on('decode:error', ({ error }) => errors.push(error));

    const error = await engine.addTrackFromFiles([first, damaged, third]).catch((e) => e);

    expect(error).toBeInstanceOf(UnsupportedFormatError);
    expect(error).toMatchObject({ fileName: 'part-2.wav' });
    expect(error.message).toContain('part-2.wav');
    expect(errors).toEqual([error]);
    expect(engine.getAllTracks()).toHaveLength(0);
  });

  it('rejects an empty list', async () => {
    await expect(engine.addTrackFromFiles([])).rejects.toThrow('No clips to join');
  });
});
