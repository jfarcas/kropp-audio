# KroppAudio

> Modern TypeScript-first audio cutting and mixing library for the web.

## Packages

| Package | Description |
|---------|-------------|
| `@kropp-audio/core` | Headless audio engine (cut, mix, export) |
| `@kropp-audio/renderer-canvas` | Canvas 2D waveform renderer |
| `@kropp-audio/processor-remote` | Backend processing adapter (optional) |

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

## License

MIT
