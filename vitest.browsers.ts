import { fileURLToPath } from 'node:url';
import type { playwright } from '@vitest/browser-playwright';
import type { BrowserInstanceOption } from 'vitest/node';

/** The browsers that run the tests. In all of them the audio can start without a user. */
export function getBrowserInstances(provider: typeof playwright): BrowserInstanceOption[] {
  return [
    {
      name: 'chromium',
      browser: 'chromium',
      provider: provider({
        launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] },
      }),
    },
    {
      name: 'firefox',
      browser: 'firefox',
      provider: provider({
        launchOptions: { firefoxUserPrefs: { 'media.autoplay.default': 0 } },
      }),
    },
    {
      name: 'webkit',
      browser: 'webkit',
      // It has no option to allow it.
      setupFiles: [fileURLToPath(new URL('./vitest.allow-audio.ts', import.meta.url))],
    },
  ];
}
