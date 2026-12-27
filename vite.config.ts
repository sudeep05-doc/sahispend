import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/** Writes the service worker with the exact list of files this build needs to open offline. */
function offline(): Plugin {
  return {
    name: 'offline', apply: 'build', enforce: 'post',
    generateBundle(_, bundle) {
      const files = ['/', '/theme.js', '/manifest.webmanifest', '/icon-192.png', ...Object.keys(bundle).filter((f) => f.startsWith('assets/') && !f.includes('vietnamese')).map((f) => `/${f}`)];
      const version = createHash('sha256').update(files.join() + readFileSync('client/index.html') + readFileSync('client/sw.js')).digest('hex').slice(0, 12);
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: `const VERSION = '${version}';\nconst FILES = ${JSON.stringify(files)};\n${readFileSync('client/sw.js', 'utf8')}` });
    },
  };
}

export default defineConfig({
  root: 'client',
  plugins: [react(), offline()],
  build: { outDir: '../dist', emptyOutDir: true },
  server: { port: 5178, proxy: { '/api': 'http://localhost:8788' } },
});
