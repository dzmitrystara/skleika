import { defineConfig, devices } from '@playwright/test';
import { ADMIN_ID, API, API_PORT, BOT_TOKEN, GAME, GAME_PORT } from './support/env.ts';

const vars = { BOT_TOKEN, ADMIN_ID, TG_API: `${GAME}/tg`, GAME_ORIGIN: GAME };

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : undefined,
  forbidOnly: !!process.env.CI,
  retries: 0, // нестабильный тест должен быть виден, а не спрятан повтором
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { ...devices['Pixel 7'], ignoreHTTPSErrors: true, trace: 'retain-on-failure' },
  webServer: [
    { command: `node support/game-server.mjs ${GAME_PORT} ${API}`, url: `${GAME}/tg-calls`, reuseExistingServer: false },
    {
      command: `npx wrangler dev --ip 127.0.0.1 --port ${API_PORT} --local-protocol https --persist-to ../e2e/.state ${Object.entries(vars).map(([k, v]) => `--var ${k}:${v}`).join(' ')}`,
      cwd: '../server', url: API, ignoreHTTPSErrors: true, reuseExistingServer: false, timeout: 120_000,
      env: { WRANGLER_SEND_METRICS: 'false', CI: '1' },
    },
  ],
});
