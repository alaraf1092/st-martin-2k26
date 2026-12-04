import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'node:path';

// GitHub Pages serves a project site from /<repo>/. Override with VITE_BASE_PATH ("/" for a custom domain).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const base = env.VITE_BASE_PATH || '/st-martin-2k26/';
  return {
    base,
    resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
    build: { sourcemap: false, chunkSizeWarningLimit: 900 },
    plugins: [
      react(),
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        registerType: 'prompt',
        injectRegister: false,
        injectManifest: { globPatterns: ['**/*.{js,css,html,svg,png,woff2,webmanifest}'], maximumFileSizeToCacheInBytes: 3_000_000 },
        devOptions: { enabled: false },
        manifest: {
          id: base,
          name: "ST. MARTIN '26",
          short_name: "St. Martin '26",
          description: '8 Friends. One Island. Endless Memories. Group tour money, plans and memories.',
          lang: 'en',
          start_url: base,
          scope: base,
          display: 'standalone',
          orientation: 'portrait',
          background_color: '#0A1F33',
          theme_color: '#0A1F33',
          categories: ['travel', 'finance'],
          icons: [
            { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
          shortcuts: [
            { name: 'Add payment', url: `${base}add/payment`, icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }] },
            { name: 'Add expense', url: `${base}add/expense`, icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }] },
          ],
        },
      }),
    ],
  };
});
