/// <reference types="vitest" />
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'path';
import { fileURLToPath } from 'url';
import seoPrerender from './vite/seoPrerender.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  build: {
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          // El arranque de la demo va en su propio trozo, el primero que importa la entrada: si se
          // queda dentro de ella, los trozos compartidos (http, store) se evalúan antes y leen el
          // `localStorage` real en vez del de la demo.
          if (/\/src\/demo\/(boot|mode|backend)\.ts$/.test(id)) return 'demo-boot';
          if (!id.includes('node_modules')) return;

          if (id.includes('lucide-react')) return 'icons';
          if (id.includes('@tanstack')) return 'data-vendor';
          if (id.includes('@react-oauth')) return 'auth-vendor';
          if (id.includes('react-hot-toast')) return 'toast-vendor';
          if (id.includes('html2canvas')) return 'html2canvas';
          if (id.includes('zustand')) return 'store-vendor';

          if (
            id.includes('/node_modules/react/') ||
            id.includes('/node_modules/react-dom/') ||
            id.includes('/node_modules/react-router-dom/') ||
            id.includes('/node_modules/scheduler/')
          ) {
            return 'react-core';
          }
        },
      },
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    seoPrerender(),
    VitePWA({
      strategies: 'generateSW',
      registerType: 'autoUpdate',
      // Lo registra PwaUpdater, que decide cuándo recargar sin borrar lo que se está escribiendo.
      injectRegister: false,
      includeAssets: [
        'favicon.ico',
        'favicon-paper.png',
        'apple-touch-icon-dark.png',
        'icon-paper-192.png',
        'icon-paper-512.png',
        'maskable-paper-512.png',
        'favicon-dark.png',
        'icon-dark-192.png',
      ],
      manifest: {
        name: 'PorrApp · Porra entre amigos de fútbol, F1, UFC y más',
        short_name: 'PorrApp',
        description:
          'Crea gratis una porra entre amigos de LaLiga, la Champions, la F1, la UFC, la NBA o el tenis. Los puntos y la clasificación se calculan solos.',
        lang: 'es',
        dir: 'ltr',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#0c0d10',
        theme_color: '#0c0d10',
        categories: ['sports', 'entertainment'],
        icons: [
          { src: '/icon-paper-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icon-paper-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          {
            src: '/maskable-paper-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // Con `injectRegister: false` el plugin no los pone solo, y sin ellos la versión nueva
        // se quedaría esperando sin activarse.
        skipWaiting: true,
        clientsClaim: true,
        importScripts: ['/sw-cleanup.js', '/sw-push.js'],
        // Las plantillas se descargan y la baja de los correos la sirve el servidor: abrir su dirección no
        // debe devolver la app.
        navigateFallbackDenylist: [/^\/api(?:\/|$)/, /^\/plantillas\//, /^\/baja-avisos/],
        globPatterns: ['**/*.{js,css,html,ico,svg}'],
        // html2canvas solo se carga con import() al compartir la clasificación: se baja al usarlo.
        // Las banderas y logos (≈650 KB) se guardan al verlos, no todos en la primera visita.
        globIgnores: [
          '**/updates/**',
          '**/og-portada.jpg',
          '**/assets/html2canvas-*.js',
          '**/flags/**',
          '**/logos/**',
        ],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => /^\/assets\/html2canvas-[\w-]+\.js$/.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'lazy-chunks-cache',
              expiration: { maxEntries: 2 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Solo la API propia: sin sameOrigin también atrapaba fotos externas como randomuser.me/api/…,
            // y el fetch() del service worker las bloqueaba (connect-src) y salían las iniciales.
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/api/'),
            handler: 'NetworkOnly',
          },
          {
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && /^\/(?:flags|logos)\//.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'local-images-cache',
              expiration: { maxEntries: 150, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // El modelo 3D del crupier (≈2 MB): se guarda al verlo la primera vez y se renueva por detrás.
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && url.pathname === '/poker/crupier.glb',
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'poker-3d-cache',
              expiration: { maxEntries: 1 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: ({ url }) =>
              url.hostname === 'flagcdn.com' || url.hostname.endsWith('.espncdn.com'),
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'cdn-images-cache-v2',
              expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 7 },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    // Solo en los tests: cspHashes.test.ts lee la CSP de SecurityConfig.java del backend.
    ...(process.env.VITEST ? { fs: { allow: ['..'] } } : {}),
    proxy: {
      // API_PROXY_TARGET permite usar otra API (p. ej. la de producción en modo demo).
      '/api': {
        target: process.env.API_PROXY_TARGET || 'http://localhost:8080',
        changeOrigin: true,
        // Reenvía también /api/ws: sin esto los avisos en tiempo real no llegan en desarrollo.
        ws: true,
      },
      // Permite probar la imagen de invitación contra el backend local.
      '^/join/[^/]+/image\\.png(?:\\?|$)': {
        target: process.env.API_PROXY_TARGET || 'http://localhost:8080',
        changeOrigin: true,
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/test/setup.ts',
    exclude: ['node_modules/**', 'e2e/**'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/test/**', 'src/**/*.d.ts', 'src/main.tsx'],
      reporter: ['text-summary', 'html', 'json-summary'],
      // Un par de puntos por debajo de la cobertura actual, para que no baje. utils/ guarda la
      // lógica de puntos, cuadros y validación, y hooks/ la carga y el guardado de datos: exigen más.
      thresholds: {
        lines: 82,
        statements: 81,
        functions: 76,
        branches: 72,
        'src/utils/**': { lines: 93, statements: 92, functions: 94, branches: 84 },
        'src/hooks/**': { lines: 89, statements: 87, functions: 87, branches: 79 },
      },
    },
  },
});
