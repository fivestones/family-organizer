import 'server-only';

import type { ServerSays } from '@family-organizer/data/session/check-in';
import { getDb, type AppDatabase } from './db';

/**
 * What every client is told when it starts (docs/powersync-migration.md, "The cutover protocol"): what a
 * device's local database has to match, the oldest build that may run, and whether changes are paused.
 */
export async function readClientConfig(familyMemberId: string | null = null): Promise<ServerSays> {
    const row = await getDb().selectFrom('installation').selectAll().executeTakeFirstOrThrow();
    return {
        installationId: row.id,
        dataGeneration: row.data_generation,
        writesFrozen: frozenFor(row, familyMemberId),
        minClientBuild: row.min_client_build,
        powersyncUrl: process.env.POWERSYNC_URL || '/powersync',
    };
}

// What the gate goes by when the database does not answer. A freeze holds through that, and so does its absence.
let lastRead: ServerSays | null = null;

/** The same for the gate (proxy.ts), which must have an answer to every request. Null until the database has once answered. */
export async function lastReadConfig(): Promise<ServerSays | null> {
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
