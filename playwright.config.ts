import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  workers: 1, // Keeps memory use low on an 8 GB PC.
  timeout: 90_000, // Cleaning a page takes several times longer on a laptop running on battery.
  expect: { timeout: 15_000 },
  // Without its service worker, tests can stand in for the app's files. One test file turns it on.
  use: { baseURL: 'http://localhost:5181', trace: 'retain-on-failure', serviceWorkers: 'block' },
  projects: [
    // Real WebKit, the closest match to Safari. Windows Smart App Control blocks it.
    { name: 'iphone-webkit', use: { ...devices['iPhone 15'] } },
    // iPhone screen size and touch only. This is Chromium, so it says nothing about Safari.
    { name: 'iphone-size', use: { ...devices['iPhone 15'], browserName: 'chromium' } },
    { name: 'android', use: { ...devices['Pixel 7'] } },
    { name: 'windows', use: { ...devices['Desktop Chrome'] }, testMatch: /(app|home|images|pdf)\.spec/ },
  ],
  webServer: {
    command: 'npx vite preview --port 5181',
    url: 'http://localhost:5181',
    reuseExistingServer: false,
  },
})
