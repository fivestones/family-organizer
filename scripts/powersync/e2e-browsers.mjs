#!/usr/bin/env node
// Runs the browser tests in e2e-sync/ in Chromium, Firefox and WebKit side by side, each against a stack of its own.
//
//   npm run build && node scripts/powersync/e2e-browsers.mjs                    every spec
//   node scripts/powersync/e2e-browsers.mjs chore-day.spec.ts allowance.spec.ts   these, on the build there is
//
// What each browser says is kept in test-results/<browser>.log. A failure is printed at the end.

import { spawn } from 'node:child_process';
import { createWriteStream, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { prepareStandalone } from './prepare-standalone.mjs';

const BROWSERS = ['chromium', 'firefox', 'webkit'];
const logs = path.join(process.cwd(), 'test-results');
mkdirSync(logs, { recursive: true });
prepareStandalone();

const started = Date.now();
const running = BROWSERS.map((browser, slot) => {
    const file = path.join(logs, `${browser}.log`);
    const log = createWriteStream(file);
    const child = spawn('npx', ['playwright', 'test', '--config', 'playwright.sync.config.ts', ...process.argv.slice(2), '--project', browser], {
        env: { ...process.env, SYNC_TEST_SLOT: String(slot), SYNC_E2E_PREPARED: '1' },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.pipe(log);
    child.stderr.pipe(log);
    const ended = new Promise((resolve) =>
        child.on('close', (code) => {
            const said = readFileSync(file, 'utf8');
            const totals = said.split('\n').filter((line) => /^\s+\d+ (passed|failed|flaky|skipped|did not run)/.test(line)).map((line) => line.trim());
            console.log(`${browser}: ${code === 0 ? 'passed' : 'FAILED'} after ${Math.round((Date.now() - started) / 1000)}s · ${totals.join(', ') || 'no tests ran'}`);
            resolve({ browser, code: code ?? 1, said });
        })
    );
    return { child, ended };
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => running.forEach(({ child }) => child.kill(signal)));

const results = await Promise.all(running.map(({ ended }) => ended));
for (const { browser, code, said } of results) {
    if (code === 0) continue;
    const from = said.search(/^\s+1\) \[/m);
    console.log(`\n=== ${browser}\n${from >= 0 ? said.slice(from) : said.slice(-4000)}`);
}
process.exit(results.some(({ code }) => code !== 0) ? 1 : 0);
