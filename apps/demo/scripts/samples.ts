/**
 * Downloads the long sample of the demo, a public domain audiobook of LibriVox in seven parts, and
 * joins them in one file with its peaks. Needs ffmpeg.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SOURCE = 'https://archive.org/download/the_way_of_peace_0901_librivox';
const PART_HASHES = [
  '79d5be853cf583abe70c3e143962a9c0d01088c72a744f98b4f0e165f9d42622',
  'e517f87457e19bb94f2c6f6dc6ec2ddd7eab273e567e3ea737c7e1e09f668736',
  'fb3f4c92fba08259d2d502f0dacab4e4b90ab6008402a6a11f9bf9defe16b8ab',
  'c01d0f6b2e1e57a3ab67700520601bae69db87fb3bf0da80632cda8e9c373085',
  '5d3207f64a8949e1ece115c91bac773c40bec5a3a67bc91815fef572e020cc72',
  '9107419d6cfc9235b359fa92a15b44424da6cb0ee6fdf08b84639559a31beaa5',
  'dbf44a29f2aa63e4303ae4ab00c728308e0a9c721caafb5119b9ed424e88445e',
];
const output = join(import.meta.dir, '../public/samples/the-way-of-peace.mp3');

function run(command: string[]) {
  const { success } = Bun.spawnSync(command, { stdout: 'inherit', stderr: 'inherit' });
  if (!success) throw new Error(`${command[0]} failed`);
}

async function downloadPart(hash: string, index: number, folder: string): Promise<string> {
  const url = `${SOURCE}/wayofpeace_${index + 1}_jamesallen_64kb.mp3`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  const audio = await response.arrayBuffer();
  const received = new Bun.CryptoHasher('sha256').update(audio).digest('hex');
  if (received !== hash) throw new Error(`${url} is not the expected file`);
  const file = join(folder, `${index}.mp3`);
  await Bun.write(file, audio);
  return file;
}

const folder = await mkdtemp(join(tmpdir(), 'kropp-samples-'));
try {
  const parts = await Promise.all(
    PART_HASHES.map((hash, index) => downloadPart(hash, index, folder)),
  );
  const list = join(folder, 'parts.txt');
  await Bun.write(list, parts.map((part) => `file '${part}'\n`).join(''));
  run([
    'ffmpeg',
    ...['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list],
    ...['-map', '0:a', '-c', 'copy', '-write_xing', '0', output],
  ]);
  run([process.execPath, join(import.meta.dir, 'peaks.ts'), output]);
} finally {
  await rm(folder, { recursive: true });
}
