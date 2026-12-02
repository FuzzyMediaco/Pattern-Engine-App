import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rolldownOptions: { output: { chunkFileNames: 'studio-assets/[name]-[hash].js' } },
  },
  worker: {
    format: 'es',
    rolldownOptions: {
      output: {
        entryFileNames: 'studio-assets/[name]-[hash].js',
        chunkFileNames: 'studio-assets/[name]-[hash].js',
      },
    },
  },
  server: { host: '0.0.0.0', port: 3000 },
  // The studio uses a single URL. Unknown paths, including a retired download,
  // must never be rewritten to the studio's HTML by the preview/dev servers.
  appType: 'mpa',
});
