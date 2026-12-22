import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const srcPath = decodeURIComponent(
  new URL('./src', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'),
);

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': srcPath,
    },  
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom', 'react-router-dom'],
          'vendor-state': ['@reduxjs/toolkit', 'react-redux', 'axios'],
          'vendor-forms': ['react-hook-form', '@hookform/resolvers', 'zod'],
          'vendor-ui': ['lucide-react', 'sonner'],
          'mock-adapter': [
            './src/services/mock/mockDb.ts',
            './src/services/mock/phase2Seed.ts',
            './src/services/mock/phase2Handlers.ts',
            './src/services/mock/phase3Seed.ts',
            './src/services/mock/phase3Handlers.ts',
            './src/services/mock/mockAdapter.ts',
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    host: true,
  },
});
