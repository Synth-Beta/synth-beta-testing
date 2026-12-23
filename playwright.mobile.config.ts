import { defineConfig, devices } from '@playwright/test';

// E2E_EMAIL / E2E_PASSWORD live in .env.local (not committed). Missing file is fine.
try { process.loadEnvFile('.env.local'); } catch {}

const { defaultBrowserType: _webkit, ...iPhone } = devices['iPhone 15'];

// Runs the real Expo app (mobile/) through react-native-web at iPhone size, so mobile screens can be
// driven from Windows. Run: npm run test:e2e:mobile
// shortcut: no native code runs here (Alert, maps, push, Apple sign-in, keyboard), use a simulator or TestFlight for those.
export default defineConfig({
  testDir: './e2e-mobile',
  globalSetup: './e2e-mobile/warm.setup.ts',
  timeout: 180_000, // Metro dev pages are slow to load on a busy laptop
  retries: 0,
  workers: 1, // tests share one test account
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report/mobile' }]],
  outputDir: 'test-results/mobile',
  use: {
    ...iPhone,
    geolocation: { latitude: 38.9, longitude: -77.04 }, // DC
    permissions: ['geolocation'],
    baseURL: 'http://localhost:8090',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'iphone-chromium', use: { browserName: 'chromium' } }],
  webServer: {
    command: 'npx expo start --web --port 8090',
    cwd: './mobile',
    env: { BROWSER: 'none' },
    url: 'http://localhost:8090/status',
    reuseExistingServer: true,
    timeout: 300_000, // Metro alone needs over a minute to start, longer when the laptop is busy
  },
});
