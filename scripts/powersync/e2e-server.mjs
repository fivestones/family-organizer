#!/usr/bin/env node
// Runs the app on PowerSync for the browser tests in e2e-sync/: the throwaway Postgres and sync service from
// test-stack.mjs, and the production build of the app pointed at them. Stops all of it when it is told to stop.
//
//   npm run build && node scripts/powersync/e2e-server.mjs
//
// Playwright starts this itself (playwright.sync.config.ts). The app listens on 127.0.0.1:3210, or the port
// of its slot (test-slot.mjs).

import { execFileSync, spawn } from 'node:child_process';
import { prepareStandalone, standalone } from './prepare-standalone.mjs';
import { appPort, stackSettings } from './test-slot.mjs';

const root = process.cwd();
// e2e-browsers.mjs has done this once for the three copies it starts.
if (!process.env.SYNC_E2E_PREPARED) prepareStandalone();

execFileSync('node', ['scripts/powersync/test-stack.mjs', 'up'], { cwd: root, stdio: 'inherit' });
const env = stackSettings();
// Files a test uploads go to this copy's own storage, or nowhere.
if (!/^http:\/\/127\.0\.0\.1:/.test(env.S3_ENDPOINT ?? '')) throw new Error('The test stack has no file storage of its own.');

const server = spawn('node', ['server.js'], {
    cwd: standalone,
    stdio: 'inherit',
    env: {
        ...process.env,
        ...env,
        PORT: appPort,
        HOSTNAME: '127.0.0.1',
        NODE_ENV: 'production',
        DEVICE_ACCESS_KEY: 'sync-e2e-device-key',
        DATA_BACKEND: 'powersync',
        // A test's dates are its own, and no test asks anything of somebody else's site.
        NEPALI_CALENDAR_CHECK: 'off',
    },
});

let stopping = false;
function stop() {
    if (stopping) return;
    stopping = true;
    server.kill('SIGTERM');
    try {
        execFileSync('node', ['scripts/powersync/test-stack.mjs', 'down'], { cwd: root, stdio: 'inherit' });
    } catch {
        // Nothing more to do about a stack that will not stop.
    }
    process.exit(0);
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
server.on('exit', stop);
