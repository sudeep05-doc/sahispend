import { createHash } from 'node:crypto';
import { createReadStream, readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const OCR_VERSION = JSON.parse(readFileSync('node_modules/tesseract.js/package.json', 'utf8')).version as string;
/** The receipt reader's own files. Served from this site, so photos and requests never go anywhere else. */
const OCR: Record<string, string> = {
  'worker.min.js': 'node_modules/tesseract.js/dist/worker.min.js',
  'eng.traineddata.gz': 'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
  ...Object.fromEntries(['lstm', 'simd-lstm', 'relaxedsimd-lstm'].map((v) => [`tesseract-core-${v}.wasm.js`, `node_modules/tesseract.js-core/tesseract-core-${v}.wasm.js`])),
};
function receiptReader(): Plugin {
  return {
    name: 'receipt-reader',
    generateBundle() { for (const [name, path] of Object.entries(OCR)) this.emitFile({ type: 'asset', fileName: `ocr/${OCR_VERSION}/${name}`, source: readFileSync(path) }); },
    configureServer(server) {
      server.middlewares.use(`/ocr/${OCR_VERSION}/`, (req, res, next) => { const path = OCR[req.url!.slice(1)]; if (path) createReadStream(path).pipe(res.setHeader('content-type', path.endsWith('.js') ? 'text/javascript' : 'application/gzip')); else next(); });
    },
  };
}

/** Writes the service worker with the exact list of files this build needs to open offline. */
function offline(): Plugin {
  return {
    name: 'offline', apply: 'build', enforce: 'post',
    generateBundle(_, bundle) {
      const files = ['/', '/theme.js', '/manifest.webmanifest', '/icon-192.png', ...Object.keys(bundle).filter((f) => f.startsWith('assets/') && !/vietnamese|pdf/.test(f)).map((f) => `/${f}`)];
      const version = createHash('sha256').update(files.join() + readFileSync('client/index.html') + readFileSync('client/sw.js')).digest('hex').slice(0, 12);
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: `const VERSION = '${version}';\nconst OCR_VERSION = '${OCR_VERSION}';\nconst FILES = ${JSON.stringify(files)};\n${readFileSync('client/sw.js', 'utf8')}` });
    },
  };
}

export default defineConfig({
  root: 'client',
  define: { __OCR__: JSON.stringify(`/ocr/${OCR_VERSION}`) },
  plugins: [react(), receiptReader(), offline()],
  build: { outDir: '../dist', emptyOutDir: true, rollupOptions: { output: { chunkFileNames: (c) => (c.moduleIds.some((m) => m.includes('pdfjs-dist')) ? 'assets/pdf-[hash].js' : 'assets/[name]-[hash].js') } } },
  server: { port: 5178, proxy: { '/api': 'http://localhost:8788' } },
});
