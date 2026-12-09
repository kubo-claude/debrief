import { defineConfig } from '@playwright/test';

const PORT = 4173;
export default defineConfig({
  testDir: 'tests',
  testMatch: /.*\.spec\.js/,
  workers: 2,
  fullyParallel: true,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}/debrief/`,
    channel: 'msedge',
    headless: true,
    hasTouch: true,
    serviceWorkers: 'allow',
    acceptDownloads: true,
    permissions: ['clipboard-read', 'clipboard-write'],
  },
  projects: [
    { name: 'ipad-portrait', use: { viewport: { width: 1024, height: 1366 } } },
    { name: 'ipad-landscape', use: { viewport: { width: 1366, height: 1024 } } },
  ],
  webServer: {
    command: `node tools/serve.mjs ${PORT}`,
    url: `http://localhost:${PORT}/debrief/`,
    reuseExistingServer: true,
  },
});
