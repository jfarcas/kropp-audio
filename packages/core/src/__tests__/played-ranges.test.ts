import { describe, expect, it } from 'vitest';
import { getPlayedRanges, toPlayedMs, toTimelineMs } from '../played-ranges';

const range = { startMs: 100, endMs: 900 };
const gaps = [
  { startMs: 300, endMs: 400 },
  { startMs: 600, endMs: 750 },
];
const ranges = [
  { startMs: 100, endMs: 300 },
  { startMs: 400, endMs: 600 },
  { startMs: 750, endMs: 900 },
];

describe('played ranges', () => {
  it('are what the gaps leave of the range', () => {
    expect(getPlayedRanges({ range, gaps })).toEqual(ranges);
  });

  it('are the whole range without gaps', () => {
    expect(getPlayedRanges({ range })).toEqual([range]);
  });

  it.each([
    [100, 0],
    [250, 150],
    [400, 200],
    [500, 300],
    [750, 400],
    [900, 550],
  ])('turn the position %d into %d ms of playback, and back', (timeMs, playedMs) => {
    expect(toPlayedMs(ranges, timeMs)).toBe(playedMs);
    expect(toTimelineMs(ranges, playedMs)).toBe(timeMs);
  });

  it('do not play the time of a gap', () => {
    expect(toPlayedMs(ranges, 350)).toBe(200);
  });

  it('continue after the end of the last one', () => {
    expect(toTimelineMs(ranges, 580)).toBe(930);
  });
});
