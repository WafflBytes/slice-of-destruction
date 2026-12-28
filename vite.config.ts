import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/** The build contains Three.js and Jolt, whose licences ask for their notices to travel with every copy. */
const notices = (): Plugin => ({
  name: 'third-party-notices', enforce: 'post',
  transformIndexHtml: html => {
    const text = ['three', 'jolt-physics'].map(p => `${p}\n\n${readFileSync(new URL(`./node_modules/${p}/LICENSE`, import.meta.url), 'utf8').trim()}`).join('\n\n----------\n\n').replace(/--+/g, '==');
    return html.replace(/<!doctype html>/i, m => `${m}\n<!--\nSlice of Destruction, MIT License, https://github.com/WafflBytes/slice-of-destruction\nThis file includes the following software:\n\n${text}\n-->`);
  },
});

export default defineConfig(({ command }) => ({
  base: './',
  // The build is one self-contained HTML file, so it can be opened by double-click.
  plugins: command === 'build' ? [viteSingleFile(), notices()] : [],
  server: { port: 5173, strictPort: true, hmr: false },
  build: { target: 'es2022', chunkSizeWarningLimit: 20000, assetsInlineLimit: 100_000_000 },
}));
