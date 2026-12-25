import 'server-only';

import type { ServerSays } from '@family-organizer/data/session/check-in';
import { getDb, isPostgresConfigured, type AppDatabase } from './db';

/**
 * What every client is told when it starts (docs/powersync-migration.md, "The cutover protocol"): which backend to
 * use, and what a device's local database has to match. A deployment with no Postgres is on InstantDB.
 */
export async function readClientConfig(familyMemberId: string | null = null): Promise<ServerSays> {
    if (!isPostgresConfigured()) return { backend: 'instant' };
    const row = await getDb().selectFrom('installation').selectAll().executeTakeFirstOrThrow();
    return {
        backend: row.backend,
        installationId: row.id,
        dataGeneration: row.data_generation,
        writesFrozen: frozenFor(row, familyMemberId),
        minClientBuild: row.min_client_build,
        powersyncUrl: process.env.POWERSYNC_URL || '/powersync',
    };
}

// What the gate goes by when the database does not answer. A freeze holds through that, and so does its absence.
let lastRead: ServerSays = { backend: 'instant' };

/** The same for the gate (proxy.ts), which must have an answer to every request. */
export async function lastReadConfig(): Promise<ServerSays> {
    try {
        lastRead = await readClientConfig();
    } catch (error) {
        console.error('[installation] the database could not be asked whether writes are frozen', error);
    }
    return lastRead;
}

/** Writes are frozen for everyone but the one person they may have been opened for. */
const frozenFor = (row: { writes_frozen: boolean; writes_open_for: string | null }, familyMemberId: string | null) =>
    row.writes_frozen && (row.writes_open_for === null || row.writes_open_for !== familyMemberId);

/** Whether a change is refused just now, asked for by this person or by nobody in particular. */
export async function writesAreFrozen(db: Pick<AppDatabase, 'selectFrom'>, familyMemberId: string | null = null): Promise<boolean> {
    return frozenFor(await db.selectFrom('installation').select(['writes_frozen', 'writes_open_for']).executeTakeFirstOrThrow(), familyMemberId);
}

/**
 * What is wrong when the server's own setting and the one its clients are told are not the same: one decides which
 * app's pages are shown, the other which database a device uses. Nothing when they agree.
 */
export function backendDisagreement(shows: string | undefined, clientsAreTold: string): string | null {
    const pages = shows === 'powersync' ? 'powersync' : 'instant';
    if (pages === clientsAreTold) return null;
    return pages === 'powersync'
        ? 'DATA_BACKEND shows the pages of the app on PowerSync, while the installation tells devices to use InstantDB. If the move is meant, run scripts/powersync/installation.mjs backend powersync.'
        : 'The installation tells devices to use PowerSync, while the pages shown are those of the app on InstantDB. Set DATA_BACKEND=powersync and restart the app.';
}

/**
 * Whether this deployment's clients are on PowerSync. A route with no session to go by, such as one a shortcut or
 * a scheduled job calls, serves from Postgres when they are and from InstantDB when they are not.
 */
export async function servesFromPostgres(): Promise<boolean> {
    if (!isPostgresConfigured()) return false;
    const row = await getDb().selectFrom('installation').select('backend').executeTakeFirstOrThrow();
    return row.backend === 'powersync';
}
