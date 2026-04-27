import { defineConfig } from 'vite';

export default defineConfig({
  root: '.',
  build: {
    target: 'es2022',
  },
  server: {
    port: 3000,
    open: true,
  },
});
