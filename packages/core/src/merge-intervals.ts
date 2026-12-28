/** Start and end. */
export type Interval = [number, number];

/** Sorts the intervals and joins the ones that overlap or touch. Leaves out the empty ones. */
export function mergeIntervals(intervals: readonly Interval[]): Interval[] {
  const sorted = intervals.filter(([start, end]) => end > start).sort(([a], [b]) => a - b);

  const merged: Interval[] = [];
  for (const [start, end] of sorted) {
    const last = merged.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

/** Converts a time of the clip to the one it has without the removed intervals. */
export function toTimeWithout(removed: readonly Interval[], timeMs: number): number {
  return removed.reduce(
    (result, [start, end]) => result - Math.max(0, Math.min(timeMs, end) - Math.max(0, start)),
    timeMs,
  );
}
