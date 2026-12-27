#!/usr/bin/env node
// Runs the app on PowerSync for the browser tests in e2e-sync/: the throwaway Postgres and sync service from
// test-stack.mjs, and the production build of the app pointed at them. Stops all of it when it is told to stop.
//
//   npm run build && node scripts/powersync/e2e-server.mjs
//
// Playwright starts this itself (playwright.sync.config.ts). The app listens on 127.0.0.1:3210, or the port
// of its slot (test-slot.mjs).

import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { prepareStandalone, standalone } from './prepare-standalone.mjs';
import { appPort, envFile } from './test-slot.mjs';

const root = process.cwd();
// e2e-browsers.mjs has done this once for the three copies it starts.
if (!process.env.SYNC_E2E_PREPARED) prepareStandalone();

execFileSync('node', ['scripts/powersync/test-stack.mjs', 'up'], { cwd: root, stdio: 'inherit' });
const env = Object.fromEntries(
    readFileSync(envFile, 'utf8')
        .split('\n')
        .map((line) => /^([A-Z_]+)=(.*)$/.exec(line))
        .filter(Boolean)
        .map((match) => [match[1], match[2]])
);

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
