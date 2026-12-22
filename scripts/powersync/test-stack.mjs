#!/usr/bin/env node
// Starts and stops the throwaway Postgres, PowerSync service and file storage the live tests run against.
//
//   node scripts/powersync/test-stack.mjs up      start them, with fresh secrets, and apply the migrations
//   node scripts/powersync/test-stack.mjs down    stop them; nothing is kept
//
// The secrets and addresses are written to .migration/sync-test/env, which git ignores, for the test to read. Set
// SYNC_TEST_SLOT to run a second copy beside the first (test-slot.mjs).

import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { applyMigrations, fromPgClient } from '../../db/migrate.mjs';
import { envFile, postgresPort, powersyncPort, project, storagePort } from './test-slot.mjs';

const root = process.cwd();
const compose = (...args) => ['compose', '-p', project, '--env-file', envFile, '-f', 'docker-compose.yml', '-f', 'docker-compose.sync-test.yml', '--profile', 'powersync', ...args];
const ports = { SYNC_TEST_PROJECT: project, SYNC_TEST_POSTGRES_PORT: postgresPort, SYNC_TEST_POWERSYNC_PORT: powersyncPort, SYNC_TEST_STORAGE_PORT: storagePort };
const docker = (args) => spawnSync('docker', args, { cwd: root, env: { ...process.env, ...ports }, stdio: ['ignore', 'inherit', 'inherit'] }).status === 0;

async function up() {
    mkdirSync(path.dirname(envFile), { recursive: true });
    const secrets = execFileSync('node', ['scripts/powersync/setup-env.mjs'], { cwd: root, encoding: 'utf8' });
    const password = /^POSTGRES_PASSWORD=(.+)$/m.exec(secrets)[1];
    writeFileSync(
        envFile,
        [
            secrets.replace(/^DATABASE_URL=.*$/m, `DATABASE_URL=postgres://family_organizer:${password}@127.0.0.1:${postgresPort}/family_organizer`),
            `POWERSYNC_URL=http://127.0.0.1:${powersyncPort}`,
            '# The file storage. The server reaches it at one address and signs links for devices at another, as on a deployment.',
            `S3_ENDPOINT=http://127.0.0.1:${storagePort}`,
            `NEXT_PUBLIC_S3_ENDPOINT=http://localhost:${storagePort}`,
            'S3_BUCKET_NAME=media',
            `S3_ACCESS_KEY_ID=${randomBytes(12).toString('hex')}`,
            `S3_SECRET_ACCESS_KEY=${randomBytes(24).toString('hex')}`,
            '# The main compose file reads these for services this test does not start.',
            'DEVICE_ACCESS_KEY=unused', 'MINIO_PORT=0', 'MINIO_CONSOLE_PORT=0',
            '',
        ].join('\n')
    );
    if (!docker(compose('up', '-d', '--wait', 'fo-postgres', 'fo-powersync', 'fo-storage'))) process.exit(1);

    const databaseUrl = /^DATABASE_URL=(.+)$/m.exec(readFileSync(envFile, 'utf8'))[1];
    const client = new pg.Client({ connectionString: databaseUrl });
    await client.connect();
    try {
        const ran = await applyMigrations(fromPgClient(client));
        console.log(`Migrations applied: ${ran.length}`);
    } finally {
        await client.end();
    }
    console.log(`Ready. Postgres on 127.0.0.1:${postgresPort}, PowerSync on 127.0.0.1:${powersyncPort}, storage on 127.0.0.1:${storagePort}.`);
}

const command = process.argv[2];
if (command === 'up') await up();
else if (command === 'down') docker(compose('down', '--volumes'));
else {
    console.error('Usage: node scripts/powersync/test-stack.mjs up | down');
    process.exit(1);
}
