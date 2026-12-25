import { PGlite, type PGliteOptions } from '@electric-sql/pglite';
import { Kysely, PostgresDialect } from 'kysely';
import { applyMigrations } from '@/db/migrate.mjs';
import type { Database } from '@/db/types';
import { setDbForTests, type AppDatabase } from '@/lib/server/db';
import { POSTGRES_TYPE_PARSERS } from '@/lib/server/pg-types';

// A real Postgres, in process, with the app's migrations applied and the server's own query builder on top.
// It is one connection: whatever takes it holds it until it lets go, as a pool of one would. Two transactions
// cannot run side by side here, so anything that needs a race runs against the Postgres in the compose profile.

export interface TestDatabase {
    /** What the server's code is given. */
    db: AppDatabase;
    /** The database itself, for a test to set a scene or look at a result with plain SQL. */
    sql: PGlite;
    close(): Promise<void>;
}

const command = (text: string) => text.trimStart().split(/\s+/, 1)[0].toUpperCase();

// Creating a Postgres and applying every migration takes most of a second, and most tests here want one of their own.
// So each test file does it once, and every database it asks for starts as a copy of that one: as fresh and as fully
// migrated, in about a tenth of the time. Nothing a test writes can reach the copy the next one gets.
let migrated: Promise<Blob> | undefined;

async function migratedDataDir(): Promise<Blob> {
    const pglite = new PGlite();
    try {
        await applyMigrations(pglite);
        return await pglite.dumpDataDir('none');
    } finally {
        await pglite.close();
    }
}

/** A fresh, fully migrated Postgres and nothing on top of it. */
export async function createMigratedPostgres(options: PGliteOptions = {}): Promise<PGlite> {
    migrated ??= migratedDataDir();
    const pglite = new PGlite({ ...options, loadDataDir: await migrated });
    await pglite.waitReady;
    return pglite;
}

export async function createTestDatabase(): Promise<TestDatabase> {
    const pglite = await createMigratedPostgres({ parsers: POSTGRES_TYPE_PARSERS });

    let held: Promise<void> = Promise.resolve();
    // The same object every time: the query builder keeps what it knows about a connection by its identity.
    let letGo: () => void = () => {};
    const client = {
        async query(text: string, values: unknown[] = []) {
            const result = await pglite.query(text, values as any[]);
            return { command: command(text), rowCount: result.affectedRows ?? result.rows.length, rows: result.rows };
        },
        release() {
            letGo();
        },
    };
    const pool = {
        async connect() {
            const previous = held;
            let release: () => void = () => {};
            held = new Promise<void>((resolve) => (release = resolve));
            await previous;
            // Only now: until then the connection is still another's to let go of.
            letGo = release;
            return client;
        },
        async end() {},
    };

    const db = new Kysely<Database>({ dialect: new PostgresDialect({ pool: pool as any }) });
    setDbForTests(db);
    return {
        db,
        sql: pglite,
        async close() {
            setDbForTests(null);
            await db.destroy();
            await pglite.close();
        },
    };
}
