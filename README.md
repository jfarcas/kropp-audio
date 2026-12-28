# KroppAudio

> Modern TypeScript-first audio cutting and mixing library for the web.

> **Status:** work in progress. Loading, cutting, undoing, playing and exporting works in the core; the renderer draws all the tracks, updates by itself and lets the user edit with the mouse and the keyboard. See [PRD_STATUS.md](PRD_STATUS.md) and [REMEDIATION_PLAN.md](REMEDIATION_PLAN.md).

## Packages

| Package | Description |
|---------|-------------|
| [`@kropp-audio/core`](https://www.npmjs.com/package/@kropp-audio/core) | Headless audio engine (cut, mix, export) |
| [`@kropp-audio/renderer-canvas`](https://www.npmjs.com/package/@kropp-audio/renderer-canvas) | Canvas 2D waveform renderer |
| `@kropp-audio/angular` | Angular wrapper (incomplete, not published) |
| `@kropp-audio/react` | React wrapper (incomplete, not published) |
| `@kropp-audio/vue` | Vue wrapper (incomplete, not published) |

## Installation

```bash
npm install @kropp-audio/core @kropp-audio/renderer-canvas
```

Each package has an example: [core](packages/core/README.md#example) and [renderer-canvas](packages/renderer-canvas/README.md#example).

## Working on the library

```bash
bun install
bun run build
bun run test
```

Some tests run in a real browser. Install Chromium once before running them:

```bash
cd packages/core && bunx playwright install chromium
```

`bun run test` only uses Chromium. To run those tests in Firefox or WebKit, the engine of Safari, install the browser and use its script:

```bash
cd packages/core && bunx playwright install firefox webkit
cd ../.. && bun run test:firefox
bun run test:webkit
```

Both scripts also work inside `packages/core`, `packages/renderer-canvas` and `apps/demo`. Firefox needs a sound device, real or virtual, or it never starts to play.

## Development

```bash
bun run dev        # Watch mode for all packages
bun run lint       # Lint with Biome
bun run typecheck  # Check the types, also in the tests
bun run test       # Run tests, with Chromium for the ones that need a browser
```

## Releasing

`@kropp-audio/core` and `@kropp-audio/renderer-canvas` are published to npm from GitHub Actions, one tag for each package:

1. Merge the pull request with the new version into `main`.
2. Tag the merge commit and push the tag: `core-vX.Y.Z` or `renderer-canvas-vX.Y.Z`.

[release.yml](.github/workflows/release.yml) fails if the tag is not on `main` or does not match the version in `package.json`. When both change, publish the core first. A new minor version of the core also needs a new version of the renderer, because the renderer only accepts the minor version it was published with.

npm has to trust the workflow, in the settings of each package: "Trusted publisher", GitHub Actions, workflow `release.yml`, environment `npm`. That environment needs a required reviewer on GitHub, because a tag can carry a modified workflow. npm only allows that for a package that exists, so the first version is published by hand.

## Mouse controls

`Canvas2DRenderer` handles them on the track under the pointer:

| Action | Result |
|--------|--------|
| Drag the handle at the top of the start or the end of a clip | Changes the length of its fade in or fade out |
| Drag the header of a track up or down | Changes its place among the tracks. A line shows where it will land |
| Drag | Selects that part of the track, instead of the current selection |
| Ctrl/Cmd + drag | Adds a region to the selection |
| Drag the edge or the middle of a region | Adjusts or moves it |
| Click a region | Deselects it |
| Click anywhere else | Moves the playhead and clears the selection (Ctrl/Cmd keeps it) |
| Wheel | Zooms around the pointer |
| Shift + wheel | Scrolls the tracks up and down |

`renderer.editMode` chooses what the mouse edits, `'selection'` by default. With `'volume'` or `'pan'`, it edits the points of that automation instead of the selection:

| Action | Result |
|--------|--------|
| Click or drag on a clip | Adds a point there, and moves it |
| Drag a point | Moves it, without passing the points next to it |
| Double-click a point | Removes it |

Volume goes from 0 at the bottom to 2 at the top, and pan from left at the top to right at the bottom.

## Keyboard controls

They work while the canvas has the focus:

| Key | Result |
|-----|--------|
| Space | Plays or pauses |
| Delete or Backspace | Cuts the selected regions of all the tracks |
| Escape | Clears the selection |
| Ctrl/Cmd + Z | Undoes |
| Ctrl/Cmd + Shift + Z, or Ctrl/Cmd + Y | Redoes |
| Left and right arrows | Scroll the timeline |
| Tab and Shift + Tab | Go through the regions, and then leave the editor |

## Long audio

`addTrackFromMedia` adds audio without decoding it. 130 minutes of decoded stereo take about 2.75 GB of memory; this way the browser only downloads what it plays. The application gives the peaks, because the library does not read the whole file.

```ts
const track = await engine.addTrackFromMedia({
  url: 'https://example.com/long.mp3',
  peaks: { peaks: [new Float32Array(values)], samplesPerPeak: 1024, durationMs, sampleRate, channels: 1 },
});
engine.on('playback:error', ({ error }) => {}); // for example, when the URL expires
```

- The server has to accept range requests, or seeking does not work. If it is on another origin, it also has to allow CORS.
- Use WAV, or MP3 with a constant bit rate. In Chrome, an MP3 with a variable bit rate can sound seconds away from the playhead after seeking.
- Tested in Chrome and Firefox. Playback has not been checked in Safari.
- It has to be the only track. Drawing, playing, seeking, selecting, cutting, undoing, volume, mute, fades, `skipGaps` and `getEdit()` work.
- At each cut, playback jumps over the removed audio, which is not heard. The jump can leave a short gap, longer if the audio there has not been downloaded yet. `getEdit()` gives the exact cut.
- While it plays, a fade in of a selection takes a moment, up to about 60 ms, to get to silence at its start. `getEdit()` gives the exact fade.
- Pan, effects, automation, moving the track and `exportWAV` are not available. They throw `NotDecodedError`.

## Producing the file outside the browser

`track.getEdit()` describes the cuts and fades of a track as plain data, so an application can send them to its own backend. The library never calls one.

```ts
track.getEdit();
// {
//   sourceDurationMs: 600000,
//   segments: [{ startMs: 60000, endMs: 120000 }, { startMs: 300000, endMs: 390000 }],
//   fades: { fadeInMs: 2000, fadeInCurve: 'linear', fadeOutMs: 0, fadeOutCurve: 'linear' },
//   rangeFades: [{ startMs: 50000, endMs: 60000, direction: 'out', curve: 'linear' }],
// }
```

`segments` is what is kept, in time of the original audio. The fades apply to the result, after joining the segments:

- `fades` are the ones at its start and its end.
- `rangeFades` are the ones of `track.fadeSelections()`, in time of the result. Each one only changes its own range, from `startMs` up to `endMs`, which is exclusive. Where fades overlap, their levels are multiplied.

`getRangeFadeValue(fade, timeMs)` gives the level of one of them at a time inside its range, from 0 to 1.

It throws if the track has volume, pan, automation or active effects, because an edit cannot describe them.

## Demo

Online: <https://jfarcas.github.io/kropp-audio/>. Its [help page](https://jfarcas.github.io/kropp-audio/help.html) explains how to use the editor and how it works inside. To run it here:

```bash
bun run build
cd apps/demo && bun run dev   # http://localhost:3000
```

"Try a Sample" opens three short tracks. "Try 2 Hours of Audio" opens an audiobook without decoding it. That one is not in the repository; this downloads it, about 60 MB, and also needs ffmpeg:

```bash
cd apps/demo && bun run samples
```

It shows everything that works in the core and the renderer. A list in the toolbar chooses what the mouse edits: the selection, the volume or the pan. "Play Sel." repeats the selection while "Loop selection" is checked, and plays only the selected regions while "Skip gaps" is checked. The bar at the bottom warns when there are more than 16 tracks. Its tracks have their own headers, which are reordered by dragging their grip or with their arrow buttons.

"Open Long Audio" opens a file of up to hours without decoding it. Choose the audio and its peaks together. This script writes the peaks next to the audio, and needs [ffmpeg](https://ffmpeg.org):

```bash
cd apps/demo && bun run peaks /path/to/long.mp3   # /path/to/long.mp3.peaks.json
```

### Sample audio

It is not covered by the license of the code:

- The voice, the music and the chime were created with [ElevenLabs](https://elevenlabs.io) (elevenlabs.io).
- [The Way of Peace](https://archive.org/details/the_way_of_peace_0901_librivox), by James Allen, read by Andrea Fiore for [LibriVox](https://librivox.org). Public domain.

### Publishing the demo

[demo.yml](.github/workflows/demo.yml) publishes it to GitHub Pages:

1. Merge the pull request with the new version of `apps/demo/package.json` into `main`.
2. Tag the merge commit and push the tag: `demo-vX.Y.Z`.

On GitHub, Pages needs "GitHub Actions" as its source, and the environment `github-pages` has to allow the tags `demo-v*`.

## License

[MIT](LICENSE)
