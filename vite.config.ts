import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  build: {
    rollupOptions: {
      output: { manualChunks: { graph: ['@xyflow/react'], source: ['prismjs'] } },
    },
  },
  server: { watch: { ignored: ['**/src-tauri/**', '**/crates/**', '**/target/**'] } },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    restoreMocks: true,
  },
});
