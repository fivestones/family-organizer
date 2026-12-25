#!/usr/bin/env node
// Says what this installation tells its devices, and changes it: which backend they are on, whether changes are paused,
// and the oldest build that may run (docs/powersync-migration.md, "The cutover protocol").
//
//   DATABASE_URL=postgres://… node scripts/powersync/installation.mjs                      show it, and the devices
//   … installation.mjs backend powersync      put devices on PowerSync, or `backend instant` back on InstantDB
//   … installation.mjs freeze                 pause every change, on either backend
//   … installation.mjs open-for <member id>   let one person make changes while everyone else waits
//   … installation.mjs thaw                   let everyone make changes again
//   … installation.mjs require-build 2        turn away builds older than this
//   … installation.mjs new-generation         after replacing the data: every device throws its copy away
//
// Devices hear of it within a minute, or when they are next opened. Inside the app's container DATABASE_URL is already
// set: `docker compose exec family-organizer node scripts/powersync/installation.mjs freeze`.

import { fileURLToPath } from 'node:url';
import pg from 'pg';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const USAGE = 'Usage: installation.mjs [backend instant|powersync | freeze | open-for <member id> | thaw | require-build <number> | new-generation]';

const COMMANDS = {
    async backend(client, value) {
        if (value !== 'instant' && value !== 'powersync') throw new Error(USAGE);
        await client.query('UPDATE installation SET backend = $1', [value]);
    },
    async freeze(client) {
        await client.query('UPDATE installation SET writes_frozen = true, writes_open_for = NULL');
    },
    async 'open-for'(client, memberId) {
        if (!UUID.test(memberId ?? '')) throw new Error(USAGE);
        const { rows } = await client.query('SELECT writes_frozen, EXISTS (SELECT FROM family_members WHERE id = $1) AS known FROM installation', [memberId]);
        if (!rows[0].writes_frozen) throw new Error('Writes are not frozen, so everyone may make changes already. Run freeze first.');
        if (!rows[0].known) throw new Error('Nobody in the family has that id.');
        await client.query('UPDATE installation SET writes_open_for = $1', [memberId]);
    },
    async thaw(client) {
        await client.query('UPDATE installation SET writes_frozen = false, writes_open_for = NULL');
    },
    async 'require-build'(client, value) {
        if (!/^\d+$/.test(value ?? '')) throw new Error(USAGE);
        await client.query('UPDATE installation SET min_client_build = $1', [Number(value)]);
    },
    async 'new-generation'(client) {
        await client.query('UPDATE installation SET data_generation = data_generation + 1');
    },
};

const plural = (count, one) => `${count} ${one}${count === 1 ? '' : 's'}`;

/** What the installation says, and what stands between it and every device being ready. */
export async function describeInstallation(client) {
    const { rows: [says] } = await client.query('SELECT backend, data_generation, writes_frozen, writes_open_for, min_client_build, shared_access_until > now() AS shared, shared_access_until FROM installation');
    const { rows: [seen] } = await client.query(`
        SELECT count(*)::int AS devices,
               count(*) FILTER (WHERE reported_at IS NULL)::int AS silent,
               count(*) FILTER (WHERE client_build < (SELECT min_client_build FROM installation))::int AS old,
               count(*) FILTER (WHERE unsent_count > 0)::int AS holding,
               coalesce(sum(unsent_count), 0)::int AS unsent
        FROM devices WHERE removed_at IS NULL AND last_seen_at > now() - interval '1 month'`);
    return [
        `backend: ${says.backend}`,
        `changes: ${!says.writes_frozen ? 'open' : says.writes_open_for ? `paused for everyone but ${says.writes_open_for}` : 'paused'}`,
        `data generation: ${says.data_generation}`,
        `oldest build let in: ${says.min_client_build}`,
        `devices seen in the last month: ${seen.devices}`,
        ...(seen.silent ? [`  ${plural(seen.silent, 'device')} on a build that does not check in`] : []),
        ...(seen.old ? [`  ${plural(seen.old, 'device')} on a build too old to be let in`] : []),
        ...(seen.holding ? [`  ${plural(seen.unsent, 'change')} not sent yet, on ${plural(seen.holding, 'device')}`] : []),
        ...(says.shared ? [`  others may still come in without being on the list, until ${new Date(says.shared_access_until).toISOString()}`] : []),
    ].join('\n');
}

export async function runInstallationCommand(client, [command, value, ...rest]) {
    if (command !== undefined) {
        if (!Object.hasOwn(COMMANDS, command) || rest.length) throw new Error(USAGE);
        await COMMANDS[command](client, value);
    }
    return describeInstallation(client);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    if (!process.env.DATABASE_URL) {
        console.error("Set DATABASE_URL to the installation's Postgres database.");
        process.exit(1);
    }
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    try {
        console.log(await runInstallationCommand(client, process.argv.slice(2)));
    } catch (error) {
        console.error(error instanceof Error ? error.message : error);
        process.exitCode = 1;
    } finally {
        await client.end();
    }
}
