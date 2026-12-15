// Browser-Ende-zu-Ende-Suite (TC-104): dieselben Specs auf Chromium,
// Firefox und WebKit. Ein Lauf meldet sich je Rolle und Browser genau
// einmal an, damit die Anmelde-Ratenbegrenzung (5/min je Konto) hält;
// deshalb keine Wiederholungen und ein einzelner Worker.
import { defineConfig, devices } from '@playwright/test';
import { BASE_URL } from './env.mjs';

export default defineConfig({
  testDir: './tests',
  globalSetup: './global-setup.mjs',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    baseURL: BASE_URL,
    locale: 'de-DE',
    trace: 'off',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
