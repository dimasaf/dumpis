import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'
export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  timeout: 20000,
  expect: { timeout: 3500 },
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4174',
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
    trace: 'retain-on-failure',
    launchOptions: {
      executablePath: existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined,
    },
  },
  webServer: {
    command: 'bun run preview --bypass-lock --port 4174 --strictPort',
    url: 'http://localhost:4174',
    reuseExistingServer: true,
  },
})
