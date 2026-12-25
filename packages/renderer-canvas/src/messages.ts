import type { Region, Track } from '@kropp-audio/core';

/** What screen readers say. */
export const messages = {
  editor(tracks: Track[], durationMs: number): string {
    if (tracks.length === 0) return 'Audio editor, no tracks';
    const names = tracks.map(({ name }) => name).join(', ');
    return `Audio editor, ${formatDuration(durationMs)}, ${count(tracks.length, 'track')}: ${names}`;
  },

  region(region: Region, position: string, track: Track): string {
    const offsetMs = track.getClip()?.getOffsetMs() ?? 0;
    const start = formatDuration(offsetMs + region.startMs);
    const end = formatDuration(offsetMs + region.endMs);
    const type = region.type.charAt(0).toUpperCase() + region.type.slice(1);
    const name = region.label ? `${type} ${region.label}` : type;
    const time = region.type === 'marker' ? `at ${start}` : `from ${start} to ${end}`;
    return `${name}, ${position}, in ${track.name}, ${time}`;
  },

  selectionCleared: 'Selection cleared',
  cut: (trackName: string, regions: number) => `Cut ${count(regions, 'region')} in ${trackName}`,
  trimmed: (trackName: string, regions: number) =>
    `Trimmed ${trackName} to ${count(regions, 'region')}`,
  split: (trackName: string, timeMs: number) => `Split ${trackName} at ${formatDuration(timeMs)}`,
  undone: 'Undone',
  redone: 'Redone',
  trackAdded: (trackName: string) => `${trackName} added`,
  trackRemoved: (trackName: string) => `${trackName} removed`,
  exported: 'Export complete',
  exportFailed: (reason: string) => `Export failed: ${reason}`,
};

const count = (amount: number, noun: string) => `${amount} ${noun}${amount === 1 ? '' : 's'}`;

function formatDuration(ms: number): string {
  const hundredths = Math.round(ms / 10);
  const minutes = Math.floor(hundredths / 6_000);
  const seconds = (hundredths % 6_000) / 100;
  return minutes > 0 ? `${minutes} min ${seconds} s` : `${seconds} s`;
}
