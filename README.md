# KroppAudio

> Modern TypeScript-first audio cutting and mixing library for the web.

> **Status:** work in progress. Loading, cutting, undoing, playing and exporting works in the core; the renderer draws all the tracks, updates by itself and lets the user edit with the mouse; the keyboard shortcuts are only in the demo. See [PRD_STATUS.md](PRD_STATUS.md) and [REMEDIATION_PLAN.md](REMEDIATION_PLAN.md).

## Packages

| Package | Description |
|---------|-------------|
| `@kropp-audio/core` | Headless audio engine (cut, mix, export) |
| `@kropp-audio/renderer-canvas` | Canvas 2D waveform renderer |
| `@kropp-audio/processor-remote` | Contract types for optional backend processing; no client yet |
| `@kropp-audio/angular` | Angular wrapper (incomplete) |
| `@kropp-audio/react` | React wrapper (incomplete) |
| `@kropp-audio/vue` | Vue wrapper (incomplete) |

## Getting Started

```bash
bun install
bun run build
bun run test
```

Some tests run in a real browser. Install Chromium once before running them:

```bash
cd packages/core && bunx playwright install chromium
```

## Development

```bash
bun run dev        # Watch mode for all packages
bun run lint       # Lint with Biome
bun run test       # Run tests
```

## Mouse controls

`Canvas2DRenderer` handles them on the track under the pointer:

| Action | Result |
|--------|--------|
| Drag | Selects that part of the track, instead of the current selection |
| Ctrl/Cmd + drag | Adds a region to the selection |
| Drag the edge or the middle of a region | Adjusts or moves it |
| Click a region | Deselects it |
| Click anywhere else | Moves the playhead and clears the selection (Ctrl/Cmd keeps it) |
| Wheel | Zooms around the pointer |
| Shift + wheel | Scrolls the tracks up and down |

## Demo

```bash
bun run build
cd apps/demo && bun run dev   # http://localhost:3000
```

## License

[MIT](LICENSE)
