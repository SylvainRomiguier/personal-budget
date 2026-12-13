import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

// Développement : le proxy /api pointe vers Fastify (PORT 3000 par défaut).
export default defineConfig({
  plugins: [vue()],
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
  },
});