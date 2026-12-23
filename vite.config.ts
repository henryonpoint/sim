import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Relative base so the same build runs on GitHub Pages under /sim/ and anywhere else.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { target: 'es2023', chunkSizeWarningLimit: 2500 },
  test: { include: ['tests/**/*.test.ts'] },
});
