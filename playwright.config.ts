import { defineConfig, devices } from '@playwright/test';

// The UI is exercised against a mocked Supabase API (see tests/e2e/mock.ts).
// Live-backend E2E (real auth, realtime across two browsers) is in tests/e2e/live.spec.ts
// and only runs when E2E_SUPABASE_URL etc. are set.
const chrome = process.env.PLAYWRIGHT_CHROME || undefined;
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  fullyParallel: true,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4173/st-martin-2k26/',
    launchOptions: chrome ? { executablePath: chrome } : {},
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'mobile', use: { ...devices['Pixel 7'], launchOptions: chrome ? { executablePath: chrome } : {} } },
    { name: 'desktop', use: { viewport: { width: 1366, height: 900 } } },
  ],
  webServer: {
    command: 'VITE_SUPABASE_URL=http://127.0.0.1:54321 VITE_SUPABASE_ANON_KEY=e2e-anon VITE_VAPID_PUBLIC_KEY=BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U npx vite build --outDir dist-e2e && npx vite preview --outDir dist-e2e --port 4173 --strictPort --host 127.0.0.1',
    url: 'http://127.0.0.1:4173/st-martin-2k26/',
    timeout: 180_000,
    reuseExistingServer: !process.env.CI,
  },
});
