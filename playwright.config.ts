import { defineConfig } from '@playwright/test';
const port = Number(process.env.CODEVERSE_E2E_PORT ?? 1420);
if (!Number.isInteger(port) || port < 1024 || port > 65535)
  throw new Error('Invalid CodeVerse test port');
const url = `http://127.0.0.1:${port}`;
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  use: {
    baseURL: url,
    viewport: { width: 1440, height: 1000 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `npx vite --host 127.0.0.1 --port ${port} --strictPort`,
    url,
    reuseExistingServer: !process.env.CI,
  },
});
