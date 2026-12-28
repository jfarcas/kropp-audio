# @kropp-audio/renderer-canvas

Draws the tracks of [`@kropp-audio/core`](https://www.npmjs.com/package/@kropp-audio/core) on a canvas and lets the user edit them with the mouse and the keyboard. It updates by itself when the engine changes.

> Versions below 1.0 can change the API in any minor version.

```bash
npm install @kropp-audio/core @kropp-audio/renderer-canvas
```

## Example

```ts
import { KroppAudioEngine } from '@kropp-audio/core';
import { Canvas2DRenderer } from '@kropp-audio/renderer-canvas';

const engine = new KroppAudioEngine();
const renderer = new Canvas2DRenderer(engine, container, {
  waveColor: '#4a90d9',
  trackHeight: 120,
});

await engine.addTrackFromFile(file);

// When the editor closes
renderer.destroy();
engine.destroy();
```

The canvas takes the size of `container` when it is created. Call `renderer.resize(width, height)` when it changes.

## Controls

See the [mouse](https://github.com/jfarcas/kropp-audio#mouse-controls) and [keyboard](https://github.com/jfarcas/kropp-audio#keyboard-controls) controls.

## License

MIT
