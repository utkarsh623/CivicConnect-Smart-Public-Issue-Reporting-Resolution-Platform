import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ mode }) => ({
  ...(mode === 'staging' || mode === 'staging-browser'
    ? {
        envDir: false,
        define: {
          'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/api/v1'),
          'import.meta.env.VITE_SENTRY_DSN': 'undefined',
          'import.meta.env.VITE_TURNSTILE_SITE_KEY':
            mode === 'staging-browser' ? JSON.stringify('1x00000000000000000000AA') : 'undefined',
        },
      }
    : {}),
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/icon.svg'],
      manifest: {
        name: 'CivicConnect — Report. Track. Resolve.',
        short_name: 'CivicConnect',
        description: 'Independent civic-issue reporting and resolution tracker for India.',
        theme_color: '#0f766e',
        background_color: '#f8fafc',
        display: 'standalone',
        start_url: '/',
        icons: [
          {
            src: '/icons/icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,woff2}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/(health|ready)(?:\?|$)/, /^\/\.well-known\//],
      },
    }),
  ],
  resolve: {
    alias: {
      '@civicconnect/shared': resolve(import.meta.dirname, '../../packages/shared/src/index.ts'),
    },
  },
  build: {
    outDir: mode === 'staging' || mode === 'staging-browser' ? 'build/' + mode : 'dist',
    // maplibre-gl (~1 MB raw / ~269 kB gzip) is already isolated behind lazy route imports
    chunkSizeWarningLimit: 1100,
  },
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/api/socket.io': {
        target: process.env.VITE_PROXY_TARGET ?? 'http://localhost:4000',
        ws: true,
        changeOrigin: true,
      },
      '/api': {
        target: process.env.VITE_PROXY_TARGET ?? 'http://localhost:4000',
        changeOrigin: true,
      },
      '/health': {
        target: process.env.VITE_PROXY_TARGET ?? 'http://localhost:4000',
        changeOrigin: true,
      },
      '/ready': {
        target: process.env.VITE_PROXY_TARGET ?? 'http://localhost:4000',
        changeOrigin: true,
      },
      '/.well-known/security.txt': {
        target: process.env.VITE_PROXY_TARGET ?? 'http://localhost:4000',
        changeOrigin: true,
      },
    },
  },
}));
