import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

function swManifestPlugin(): Plugin {
  return {
    name: 'pec-sw-manifest',
    apply: 'build',
    writeBundle(options, bundle) {
      const outDir = options.dir ? path.resolve(options.dir) : path.resolve(__dirname, 'dist/web');

      // Copia assets estáticos e ExcelJS para dist/web (necessário para deploy estático na Vercel)
      const copies: Array<[string, string]> = [
        [path.resolve(__dirname, 'assets/anton.ttf'), path.join(outDir, 'anton.ttf')],
        [path.resolve(__dirname, 'assets/premio.png'), path.join(outDir, 'premio.png')],
        [path.resolve(__dirname, 'assets/cigesp.png'), path.join(outDir, 'cigesp.png')],
        [require.resolve('exceljs/dist/exceljs.min.js'), path.join(outDir, 'excel.js')],
      ];
      for (const [src, dest] of copies) {
        if (fs.existsSync(src)) fs.copyFileSync(src, dest);
      }

      const swPath = path.join(outDir, 'sw.js');
      if (!fs.existsSync(swPath)) return;

      const builtFiles = Object.keys(bundle)
        .filter((f) => !f.endsWith('.map'))
        .map((f) => '/' + f.replace(/\\/g, '/'));

      const staticAssets = [
        '/',
        '/index.html',
        '/manifest.webmanifest',
        '/icon-192.png',
        '/icon-512.png',
        '/anton.ttf',
        '/premio.png',
        '/cigesp.png',
        '/excel.js',
      ];

      const precacheUrls = Array.from(new Set([...staticAssets, ...builtFiles]));
      const hash = crypto
        .createHash('sha256')
        .update(precacheUrls.join('|') + '|' + Date.now())
        .digest('hex')
        .slice(0, 12);

      let source = fs.readFileSync(swPath, 'utf8');
      source = source
        .replace('__PEC_BUILD_VERSION__', hash)
        .replace('__PEC_PRECACHE_URLS__', JSON.stringify(precacheUrls));
      fs.writeFileSync(swPath, source, 'utf8');
    },
  };
}

export default defineConfig({
  root: path.resolve(__dirname, 'web'),
  publicDir: path.resolve(__dirname, 'web/public'),
  plugins: [react(), swManifestPlugin()],
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, 'shared'),
    },
  },
  build: {
    outDir: path.resolve(__dirname, 'dist/web'),
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    port: 5173,
    proxy: {
      '/estado': 'http://localhost:8765',
      '/tv-estado': 'http://localhost:8765',
      '/saude': 'http://localhost:8765',
      '/operar': 'http://localhost:8765',
      '/amostra': 'http://localhost:8765',
      '/arquivo': 'http://localhost:8765',
      '/anton.ttf': 'http://localhost:8765',
      '/premio.png': 'http://localhost:8765',
      '/cigesp.png': 'http://localhost:8765',
    },
  },
});
