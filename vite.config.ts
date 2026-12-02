import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ mode }) => {
  const portable = mode === 'portable';
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        disable: portable,
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg', 'apple-touch-icon.png', 'brand-symbol.svg'],
        manifest: {
          id: './', name: 'Pattern Engine', short_name: 'PatternEng',
          description: 'Sewing pattern drafting, assembly previews and print tools on your device.',
          theme_color: '#FDFBFC', background_color: '#FFFFFF',
          display: 'standalone', start_url: './', scope: './',
          icons: [
            { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: 'pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          navigateFallbackDenylist: [/^\/api\//, /\/Pattern-Engine\.html$/],
          maximumFileSizeToCacheInBytes: 16 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,png,svg,woff2}'],
          globIgnores: ['Pattern-Engine.html'],
        },
      }),
    ],
    base: './',
    define: { "import.meta.env.VITE_PORTABLE": JSON.stringify(portable) },
    worker: { format: 'es' },
    build: portable ? {
      assetsInlineLimit: () => true,
      cssCodeSplit: false,
      modulePreload: false,
      write: false,
      rolldownOptions: { output: { codeSplitting: false } },
    } : {},
    server: { host: '0.0.0.0', port: 3000 },
  };
});
