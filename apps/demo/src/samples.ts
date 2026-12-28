const FOLDER = `${import.meta.env.BASE_URL}samples/`;

export const SAMPLE_TRACKS = [
  { name: 'Voice', url: `${FOLDER}voice.mp3`, offsetMs: 1500, volume: 1 },
  { name: 'Music', url: `${FOLDER}music.mp3`, offsetMs: 0, volume: 1 },
  { name: 'Chime', url: `${FOLDER}chime.mp3`, offsetMs: 0, volume: 0.4 },
];

/** It is not in the repository. `bun run samples` downloads it. */
export const LONG_SAMPLE = {
  name: 'The Way of Peace',
  audioUrl: `${FOLDER}the-way-of-peace.mp3`,
  peaksUrl: `${FOLDER}the-way-of-peace.mp3.peaks.json`,
};
