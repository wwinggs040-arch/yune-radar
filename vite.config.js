import { defineConfig } from 'vite';

const apiPort = Number(process.env.API_PORT || process.env.PORT) || 8787;

export default defineConfig({
  base: '/',
  publicDir: 'public',
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${apiPort}`,
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2020',
    cssCodeSplit: false,
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks: {
          d3: ['d3-geo', 'd3-selection', 'd3-zoom'],
        },
      },
    },
  },
});
