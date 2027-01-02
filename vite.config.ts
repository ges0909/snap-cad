import { svelte } from '@sveltejs/vite-plugin-svelte';
import { VitePWA } from 'vite-plugin-pwa';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  base: process.env.BASE_PATH || '/',
  plugins: [
    svelte(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg'],
      manifest: {
        name: 'ScattoCAD',
        short_name: 'ScattoCAD',
        description: 'A direct, precise 2D drafting workspace.',
        theme_color: '#0b0e13',
        background_color: '#0b0e13',
        display: 'standalone',
        start_url: './',
        scope: './',
        icons: [
          { src: 'pwa-192x192-v2.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512-v2.png', sizes: '512x512', type: 'image/png' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
      },
    }),
  ],
  resolve: process.env.VITEST ? { conditions: ['browser'] } : undefined,
  test: {
    exclude: [
      ...configDefaults.exclude,
      'tests/e2e/**',
      '.worktrees/**',
      'tools/mcp/**',
    ],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,svelte}'],
      exclude: [
        'src/**/*.test.*',
        'src/**/*.spec.*',
        'src/**/*.d.ts',
        // Type-only contracts have no runtime statements to measure.
        'src/core/storage/DocumentSchema.ts',
        'src/core/storage/FileStorageProvider.ts',
      ],
      reporter: ['text', 'html', 'json'],
      reportsDirectory: './coverage',
    },
  },
  server: { port: 5173, strictPort: true },
});
