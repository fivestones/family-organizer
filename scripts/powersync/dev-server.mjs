#!/usr/bin/env node
// Runs the app in development on an empty Postgres, sync service and file storage of its own, in Docker. Nothing it is
// given is kept: stopping it with Ctrl+C throws all of it away.
//
//   npm run dev:stack
//
// It prints a link that lets a browser in, and the code the first parent is made with. A phone's simulator reaches it
// at the same address. It takes the place of slot 8 (test-slot.mjs), so tests can run beside it.

import { execFileSync, spawn } from 'node:child_process';

process.env.SYNC_TEST_SLOT ??= '8';
const { stackSettings } = await import('./test-slot.mjs');

const root = process.cwd();
const port = process.env.PORT ?? '3000';
const stack = (command) => execFileSync('node', ['scripts/powersync/test-stack.mjs', command], { cwd: root, stdio: 'inherit' });

stack('up');
// These win over the same names in a .env file, so whatever that one points at is left alone.
const env = { ...process.env, ...stackSettings(), NEPALI_CALENDAR_CHECK: 'off' };
const code = execFileSync('node', ['scripts/powersync/first-parent-code.mjs'], { cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
console.log(`\nOpen http://localhost:${port}/?activate=${env.DEVICE_ACCESS_KEY}\nSetup code for the first parent, for the next 30 minutes: ${code}\n`);

const server = spawn('npx', ['next', 'dev', '--turbo', '--port', port], { cwd: root, stdio: 'inherit', env });
let stopping = false;
function stop() {
    if (stopping) return;
    stopping = true;
    server.kill('SIGTERM');
    stack('down');
    process.exit(0);
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
server.on('exit', stop);
