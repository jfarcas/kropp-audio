import type { TimeRange } from './types';

/** What the gaps leave of the range. The gaps are sorted, disjoint and inside the range. */
export function getPlayedRanges({
  range,
  gaps = [],
}: {
  range: TimeRange;
  gaps?: readonly TimeRange[];
}): TimeRange[] {
  const starts = [range.startMs, ...gaps.map(({ endMs }) => endMs)];
  const ends = [...gaps.map(({ startMs }) => startMs), range.endMs];
  return starts.map((startMs, i) => ({ startMs, endMs: ends[i] }));
}

export function getDurationMs(ranges: readonly TimeRange[]): number {
  return ranges.reduce((sum, { startMs, endMs }) => sum + endMs - startMs, 0);
}

/** How much of the ranges is played before a position of the timeline. */
export function toPlayedMs(ranges: readonly TimeRange[], timeMs: number): number {
  return ranges.reduce(
    (sum, { startMs, endMs }) => sum + Math.max(0, Math.min(timeMs, endMs) - startMs),
    0,
  );
}

/** The position of the timeline after playing that much. It goes on after the last range. */
export function toTimelineMs(ranges: readonly TimeRange[], playedMs: number): number {
  let remainingMs = playedMs;
  for (const { startMs, endMs } of ranges.slice(0, -1)) {
    if (remainingMs < endMs - startMs) return startMs + remainingMs;
    remainingMs -= endMs - startMs;
  }
  return ranges[ranges.length - 1].startMs + remainingMs;
}
