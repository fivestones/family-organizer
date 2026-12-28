#!/usr/bin/env node
// Prints the whole .env of a new copy of the app, with freshly made secrets.
//
// It writes no file. Put what it prints in the .env of the app's folder, once, before the first `docker compose up -d`,
// and fill in the address. Running it again makes new secrets; replacing the ones in use means every device has to be
// let in again, and the database passwords would no longer match the database.
//
//   node scripts/powersync/setup-env.mjs
//   node scripts/powersync/setup-env.mjs --staging    for a second copy, in a folder of its own beside the first
//
// It needs nothing installed but Node, so before there is an image it can be run in a stock one:
//
//   docker run --rm -v "$PWD:/app:ro" -w /app node:24-alpine node scripts/powersync/setup-env.mjs > .env

import { generateKeyPairSync, randomBytes } from 'node:crypto';

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = publicKey.export({ format: 'jwk' });
const kid = `family-organizer-${new Date().toISOString().slice(0, 10)}`;
const secret = () => randomBytes(24).toString('hex');
const postgresPassword = secret();

const lines = [
    '# --- Who may open the app, and where ---',
    '# What a device presents, once, to be let in: https://<hostname>/?activate=<this>',
    `DEVICE_ACCESS_KEY=${secret()}`,
    '# The app\'s own address. Devices reach the uploaded files on it too, at /<S3_BUCKET_NAME>/.',
    'NEXT_PUBLIC_S3_ENDPOINT=https://<hostname>',
    '',
    '# --- Postgres and PowerSync (docs/powersync-migration.md) ---',
    '# The app database. The host name is the Postgres service in docker-compose.yml.',
    `POSTGRES_PASSWORD=${postgresPassword}`,
    `DATABASE_URL=postgres://family_organizer:${postgresPassword}@fo-postgres:5432/family_organizer`,
    '# The role PowerSync reads the app database through, and owns its own database with.',
    `POWERSYNC_DB_PASSWORD=${secret()}`,
    '# The key the app signs device tokens with. The private half stays with the app; PowerSync is given the public half.',
    `POWERSYNC_JWT_KID=${kid}`,
    `POWERSYNC_JWT_PRIVATE_KEY=${Buffer.from(privateKey.export({ type: 'pkcs8', format: 'pem' })).toString('base64')}`,
    `POWERSYNC_JWK_N=${jwk.n}`,
    `POWERSYNC_JWK_E=${jwk.e}`,
    '',
    '# --- File storage (VersityGW) ---',
    'S3_BUCKET_NAME=media',
    `S3_ACCESS_KEY_ID=${randomBytes(12).toString('hex')}`,
    `S3_SECRET_ACCESS_KEY=${secret()}`,
    '# Whose the files are on this machine, as uid:gid, and where they are kept.',
    'STORAGE_USER=0:0',
    'STORAGE_DIR=./storage',
    'STORAGE_METADATA_DIR=./storage-metadata',
    '',
    '# --- The import from Apple calendars ---',
    '# What its worker proves itself to the app with, and what the Apple password is kept encrypted with. A new',
    '# CALDAV_CREDENTIAL_ENCRYPTION_KEY means entering that password again in Settings.',
    `CALENDAR_SYNC_CRON_SECRET=${secret()}`,
    `CALDAV_CREDENTIAL_ENCRYPTION_KEY=${secret()}`,
];
if (process.argv.includes('--staging')) {
    lines.unshift(
        '# --- A second copy, in a folder of its own (docs/powersync-staging.md) ---',
        '# This makes every `docker compose` command in this folder a staging command.',
        'COMPOSE_FILE=docker-compose.yml:docker-compose.staging.yml',
        '# Where the reverse proxy finds staging on this machine: the app, the sync service behind /powersync/, and the',
        '# file storage behind /<S3_BUCKET_NAME>/.',
        'STAGING_APP_PORT=8440',
        'STAGING_POWERSYNC_PORT=8430',
        'STAGING_STORAGE_PORT=8450',
        ''
    );
} else {
    lines.push('', '# The Docker network the reverse proxy is on. It must exist: docker network create <name>', 'DOCKER_NETWORK_NAME=docker_default');
}
console.log(lines.join('\n'));
