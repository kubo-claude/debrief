import { defineConfig } from '@playwright/test';

const PORT = 4173;
const WEB = process.env.DEBRIEF_WEB; // the same tests against the published address
export default defineConfig({
  testDir: 'tests',
  testMatch: /.*\.spec\.js/,
  workers: 2,
  fullyParallel: true,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: WEB || `http://localhost:${PORT}/debrief/`,
    channel: 'msedge',
    headless: true,
    hasTouch: true,
    serviceWorkers: 'allow',
    acceptDownloads: true,
    permissions: ['clipboard-read', 'clipboard-write'],
  },
  projects: [
    { name: 'ipad', use: { viewport: { width: 1180, height: 820 } } },
    { name: 'iphone', use: { viewport: { width: 390, height: 844 } } },
  ],
  webServer: WEB ? undefined : {
    command: `node tools/serve.mjs ${PORT}`,
    url: `http://localhost:${PORT}/debrief/`,
    reuseExistingServer: false,
  },
});
