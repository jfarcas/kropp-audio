import { beforeEach } from 'vitest';
import { userEvent } from 'vitest/browser';

// WebKit only lets a page start audio during the 5 seconds after the user clicks on it.
beforeEach(async () => {
  const button = document.createElement('button');
  button.style.cssText = 'position: fixed; inset: 0; z-index: 2147483647';
  document.body.append(button);
  await userEvent.click(button);
  button.remove();
});
