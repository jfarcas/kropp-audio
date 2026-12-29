# @kropp-audio/core

Headless audio engine for the browser: load, cut, undo, mix, play and export audio on several tracks. It has no dependencies and draws nothing. To show the tracks and edit them with the mouse and the keyboard, add [`@kropp-audio/renderer-canvas`](https://www.npmjs.com/package/@kropp-audio/renderer-canvas).

> Versions below 1.0 can change the API in any minor version.

```bash
npm install @kropp-audio/core
```

## Example

```ts
import { KroppAudioEngine } from '@kropp-audio/core';

const engine = new KroppAudioEngine();
const track = await engine.addTrackFromFile(file, { name: 'Voice' });
engine.clearHistory(); // optional: adding a track can be undone, and this keeps it

track.setSelection(5000, 15000); // milliseconds
engine.cutSelections();
engine.undo();

track.volume = 0.8;
track.setFadeIn(500);

track.setSelection(20_000, 22_000);
track.fadeSelections('out'); // only that part

await engine.play(); // after a click or a key: browsers do not start audio on their own
const wav = await engine.exportWAV({ bitDepth: 24 }); // Blob
```

## More

- **Long audio:** `addTrackFromMedia` plays and cuts audio of hours without decoding it. [Requirements and limits](https://github.com/jfarcas/kropp-audio#long-audio).
- **Producing the file on a server:** `track.getEdit()` gives the cuts and fades as plain data. [Format](https://github.com/jfarcas/kropp-audio#producing-the-file-outside-the-browser).
- **Changes in each version:** [changelog](https://github.com/jfarcas/kropp-audio/blob/main/CHANGELOG.md), in Spanish.

The page has to be served over HTTPS or from localhost. Tested in Chromium, Firefox and WebKit for Linux. Not tested in Safari or on phones.

## License

MIT
