/**
 * Writes the peaks of an audio file next to it, for "Open Long Audio" in the demo. It reads the
 * audio as a stream, so its length does not matter. Needs ffmpeg.
 */
const PEAKS_PER_SECOND = 50;

const [file] = process.argv.slice(2);
if (!file) throw new Error('Usage: bun run peaks <audio file>');

const probe = Bun.spawnSync([
  'ffprobe',
  ...['-v', 'error', '-select_streams', 'a:0', '-of', 'json'],
  ...['-show_entries', 'stream=sample_rate,channels', file],
]);
if (!probe.success) throw new Error(probe.stderr.toString());
const [stream] = JSON.parse(probe.stdout.toString()).streams;
if (!stream) throw new Error(`No audio in ${file}`);
const sampleRate = Number(stream.sample_rate);
const samplesPerPeak = Math.round(sampleRate / PEAKS_PER_SECOND);

const ffmpeg = Bun.spawn(
  [
    'ffmpeg',
    '-v',
    'error',
    '-i',
    file,
    '-map',
    '0:a:0',
    '-f',
    's16le',
    '-acodec',
    'pcm_s16le',
    '-',
  ],
  { stdout: 'pipe', stderr: 'inherit' },
);

/** The loudest of all the channels, so a mono summary draws any audio. */
const valuesPerPeak = samplesPerPeak * stream.channels;
const peaks: number[] = [];
let values = 0;
let max = 0;
let oddByte: number | null = null;

function addValue(value: number) {
  max = Math.max(max, Math.abs(value));
  values++;
  if (values % valuesPerPeak === 0) endPeak();
}

function endPeak() {
  peaks.push(Math.round((max / 32768) * 1000) / 1000);
  max = 0;
}

for await (const chunk of ffmpeg.stdout) {
  let bytes = chunk;
  if (oddByte !== null) {
    bytes = new Uint8Array(chunk.length + 1);
    bytes[0] = oddByte;
    bytes.set(chunk, 1);
  }
  const evenLength = bytes.length - (bytes.length % 2);
  oddByte = evenLength < bytes.length ? bytes[evenLength] : null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, evenLength);
  for (let i = 0; i < evenLength; i += 2) addValue(view.getInt16(i, true));
}
if ((await ffmpeg.exited) !== 0) throw new Error('ffmpeg could not read the audio');
if (values % valuesPerPeak !== 0) endPeak();

const durationMs = (values / stream.channels / sampleRate) * 1000;
const output = `${file}.peaks.json`;
await Bun.write(
  output,
  JSON.stringify({ peaks: [peaks], samplesPerPeak, durationMs, sampleRate, channels: 1 }),
);
console.log(`${output}: ${peaks.length} peaks, ${(durationMs / 60_000).toFixed(1)} minutes`);
