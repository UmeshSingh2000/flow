import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => ({
  root: mode === 'extension' ? '.' : 'website',
  build: mode === 'extension' ? {} : { outDir: '../dist', emptyOutDir: true,
    rolldownOptions: { input: ['website/index.html', 'website/docs/index.html', 'website/app/index.html'] } },
  plugins: [react()],
  server: {
    port: 5173,
  },
}));
