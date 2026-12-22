import { defineConfig, devices } from '@playwright/test';
import { appUrl, slot } from './scripts/powersync/test-slot.mjs';

// Browser tests of the app on PowerSync (e2e-sync/). They run the production build against a throwaway Postgres
// and the real PowerSync service in Docker, which scripts/powersync/e2e-server.mjs starts and stops.
//
//   npm run build && npx playwright test --config playwright.sync.config.ts
//
// scripts/powersync/e2e-browsers.mjs runs the three browsers side by side, each in a slot of its own.
export default defineConfig({
    testDir: './e2e-sync',
    outputDir: `./test-results/sync-${slot}`,
    timeout: 60_000,
    expect: { timeout: 15_000 },
    fullyParallel: false,
    workers: 1,
    reporter: [['list']],
    use: { baseURL: appUrl, trace: 'retain-on-failure' },
    webServer: {
        command: 'node scripts/powersync/e2e-server.mjs',
        url: `${appUrl}/api/health`,
        reuseExistingServer: false,
        timeout: 180_000,
        gracefulShutdown: { signal: 'SIGTERM', timeout: 30_000 },
    },
    projects: [
        { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
        { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
        {
            name: 'webkit',
            use: {
                ...devices['Desktop Safari'],
                // WebKit's last optimizing compiler, switched off. It recompiles the whole SQLite engine for every page a
                // test opens, on every core: the payday specs took 10 to 25 seconds each with it and 3 to 5 without, and
                // other tests timed out waiting. The code run is the same. `SYNC_E2E_FULL_WEBKIT=1` leaves it on.
                launchOptions: process.env.SYNC_E2E_FULL_WEBKIT ? {} : { env: { ...(process.env as Record<string, string>), __XPC_JSC_useOMGJIT: '0' } },
            },
        },
    ],
});
