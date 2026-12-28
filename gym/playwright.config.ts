import { defineConfig } from '@playwright/test'
const url = 'http://127.0.0.1:54321', key = process.env.SUPABASE_ANON_KEY ?? 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH'
export default defineConfig({
  testDir: 'tests/e2e', timeout: 60000, workers: 3, fullyParallel: true, reporter: 'line',
  use: { viewport: { width: 390, height: 844 }, locale: 'he-IL', timezoneId: 'Asia/Jerusalem', actionTimeout: 8000 },
  webServer: [
    { command: 'npx vite build --outDir dist-e2e && npx vite preview --outDir dist-e2e --host 127.0.0.1 --port 4301 --bypass-lock', url: 'http://127.0.0.1:4301', env: { VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key } },
    { command: 'npx vite build --mode preview && npx vite preview --outDir dist-preview --host 127.0.0.1 --port 4302 --bypass-lock', url: 'http://127.0.0.1:4302' },
  ],
})
