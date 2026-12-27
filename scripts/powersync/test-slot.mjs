// Where one copy of the test stack lives. `SYNC_TEST_SLOT` numbers the copies from 0, and each has its own Docker
// project, ports and secrets, so the browser tests can run one browser to a copy, side by side.

import { readFileSync } from 'node:fs';
import path from 'node:path';

export const slot = Number(process.env.SYNC_TEST_SLOT ?? 0);
if (!Number.isInteger(slot) || slot < 0 || slot > 9) throw new Error('SYNC_TEST_SLOT is a number from 0 to 9.');

const suffix = slot === 0 ? '' : `-${slot}`;
export const project = `family-organizer-sync-test${suffix}`;
/** The secrets and addresses of this copy, written as it starts. */
export const envFile = path.join(process.cwd(), '.migration', `sync-test${suffix}`, 'env');

export const postgresPort = process.env.SYNC_TEST_POSTGRES_PORT ?? String(55433 + slot * 10);
export const powersyncPort = process.env.SYNC_TEST_POWERSYNC_PORT ?? String(58081 + slot * 10);
export const storagePort = process.env.SYNC_TEST_STORAGE_PORT ?? String(58082 + slot * 10);
/** Where the browser tests find the app. */
export const appPort = String(3210 + slot);
export const appUrl = `http://127.0.0.1:${appPort}`;

/** The settings in the text of an env file. A name may have digits in it, as `S3_ENDPOINT` does. */
export const settingsIn = (text) =>
    Object.fromEntries(
        text
            .split('\n')
            .map((line) => /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line))
            .filter(Boolean)
            .map((match) => [match[1], match[2]])
    );

/** The secrets and addresses of this copy, once it has started. */
export const stackSettings = () => settingsIn(readFileSync(envFile, 'utf8'));
