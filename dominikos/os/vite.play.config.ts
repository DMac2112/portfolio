// The stand-alone page of the block game, at /os/play/. A build of its own, run after the DominikOS
// build: it adds dist/play/ and changes nothing in the rest of dist/. The page holds the game and
// nothing else: no windows, no OS store, no other program.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { gameDefines } from './scripts/game-defines';

const here = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: path.join(here, 'play'),
  base: '/os/play/',
  worker: { format: 'es' },
  define: { ...gameDefines(here), __PAGE__: 'true' },
  plugins: [react()],
  publicDir: path.join(here, 'play', 'public'),
  server: { port: 4184, strictPort: true },
  preview: { port: 4185, strictPort: true },
  build: {
    outDir: path.join(here, 'dist', 'play'),
    emptyOutDir: true,
    target: 'es2020',
    assetsInlineLimit: 4096,
    rollupOptions: { output: { manualChunks: { vendor: ['react', 'react-dom'] } } },
  },
});
