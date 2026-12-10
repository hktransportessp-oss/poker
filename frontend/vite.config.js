import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// PWA: manifesto + service worker próprio (src/sw.js, estratégia injectManifest) com push e clique na notificação.
// O service worker só guarda arquivos públicos do app; /api, sessão e mesa vêm sempre do servidor.
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        id: '/?app=submundo-poker',
        name: 'Submundo Poker',
        short_name: 'Submundo',
        description: 'Texas Hold’em do Submundo: mesas, torneios e o Blefe.',
        lang: 'pt-BR',
        start_url: '/?origem=app',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#0b0f0d',
        theme_color: '#0b0f0d',
        categories: ['games'],
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,webp,woff2}', 'icons/*.png', 'avatars/**/*.png', 'dealer/**/*.png', 'arena/**/*.png'],
        globIgnores: ['brand/blefe.png'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
      },
      devOptions: { enabled: false },
    }),
  ],
  server: { port: 5173, host: true },
  // Para testar o app instalado localmente: vite build && vite preview (com VITE_API_BASE=same-origin)
  preview: {
    port: 4173, host: true,
    proxy: { '/api': 'http://localhost:3000', '/ws': { target: 'ws://localhost:3000', ws: true } },
  },
});
