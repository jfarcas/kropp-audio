import { defineConfig } from 'vite';

export default defineConfig({
  root: '.',
  // Works in any folder, such as the one of GitHub Pages.
  base: './',
  build: {
    target: 'es2022',
    rolldownOptions: {
      input: ['index.html', 'help.html'],
    },
  },
  server: {
    port: 3000,
    open: true,
  },
});
