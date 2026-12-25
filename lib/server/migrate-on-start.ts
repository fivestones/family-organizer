import 'server-only';

import path from 'node:path';
import pg from 'pg';
import { applyMigrations, fromPgClient } from '@/db/migrate.mjs';
import { backendDisagreement } from './installation';

/**
 * What a database that is not ready yet answers: still starting, or not yet listening, or not yet known by name
 * on the network. After a machine restarts, the app and Postgres start together, and Docker does not wait for
 * Postgres to be healthy before it starts the app again.
 */
const NOT_READY_YET = new Set(['57P03', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ECONNRESET', 'ETIMEDOUT']);

export function isNotReadyYet(error: unknown): boolean {
    const code = (error as { code?: unknown } | null)?.code;
    return typeof code === 'string' && NOT_READY_YET.has(code);
}

/** Connects once the database will have it, trying again while it is starting; any other failure is thrown at once. */
export async function connectWhenReady<T>(
    connect: () => Promise<T>,
    { tries = 60, pauseMs = 1000, pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)) } = {}
): Promise<T> {
    for (let attempt = 1; ; attempt++) {
        try {
            return await connect();
        } catch (error) {
            if (!isNotReadyYet(error) || attempt >= tries) throw error;
            if (attempt === 1) console.log('[db] waiting for the database to be ready');
            await pause(pauseMs);
        }
    }
}

/**
 * Brings the database up to the schema this build expects, before the server answers anything. Two containers
 * starting together are safe: the runner takes an advisory lock, and the second finds nothing left to apply.
 */
export async function migrateOnStart(): Promise<void> {
    const client = await connectWhenReady(async () => {
        const attempt = new pg.Client({ connectionString: process.env.DATABASE_URL });
        try {
            await attempt.connect();
            return attempt;
        } catch (error) {
            await attempt.end().catch(() => undefined);
            throw error;
        }
    });
    try {
        // Named from the working directory: once bundled, the runner's own location is no longer the repository's.
        const ran = await applyMigrations(fromPgClient(client), { dir: path.join(process.cwd(), 'db', 'migrations') });
        if (ran.length) console.log(`[db] applied ${ran.join(', ')}`);
        const { rows } = await client.query('SELECT backend FROM installation');
        const disagreement = backendDisagreement(process.env.DATA_BACKEND, rows[0].backend);
        if (disagreement) console.warn(`[config] ${disagreement}`);
    } finally {
        await client.end();
    }
}

/**
 * The same, for the server starting. One that could not bring its database up to date answers every request with
 * an error, and goes on doing so, so it stops instead and the container's restart policy tries again.
 */
export async function migrateOnStartOrStop(): Promise<void> {
    try {
        await migrateOnStart();
    } catch (error) {
        console.error('[db] could not bring the database up to date, so the server is stopping', error);
        process.exit(1);
    }
}
