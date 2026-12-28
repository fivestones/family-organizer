import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { listMigrations } from '@/db/migrate.mjs';

// Migration 0038: what hangs on a message says which conversation it is in, both what was there already and what comes
// after, whoever writes it.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [DANA, ONE, OTHER] = [id(1), id(100), id(101)];
const migrations = listMigrations() as Array<{ version: string; file: string }>;
const apply = async (file: string) => db.exec(readFileSync(file, 'utf8'));
let db: PGlite;

/** A file, a reaction and an acknowledgement on a message, which is number `n`. */
async function hangOn(n: number) {
    await db.query(`INSERT INTO message_attachments (id, message_id, name, type, url) VALUES ($1, $1, 'cake.jpg', 'image/jpeg', 'messages/cake.jpg')`, [id(n)]);
    await db.query(`INSERT INTO message_reactions (message_id, family_member_id, emoji) VALUES ($1, $2, '🎂')`, [id(n), DANA]);
    await db.query(`INSERT INTO message_acknowledgements (message_id, family_member_id, kind) VALUES ($1, $2, 'seen')`, [id(n), DANA]);
}
const threadsOf = async (table: string) => (await db.query(`SELECT message_id, thread_id FROM ${table} ORDER BY message_id`)).rows;

beforeAll(async () => {
    db = new PGlite();
    for (const migration of migrations.filter((each) => each.version < '0038')) await apply(migration.file);
    await db.query(`INSERT INTO family_members (id, name, role, sort_order) VALUES ($1, 'Dana', 'parent', 0)`, [DANA]);
    for (const thread of [ONE, OTHER]) await db.query(`INSERT INTO message_threads (id, thread_type, visibility, thread_key, title) VALUES ($1, 'group', 'members', $2, 'Hello')`, [thread, `group:${thread}`]);
    for (const [n, thread] of [[1000, ONE], [1001, OTHER], [1002, OTHER]] as const) await db.query(`INSERT INTO messages (id, thread_id, author_id, body) VALUES ($1, $2, $3, 'Hello')`, [id(n), thread, DANA]);
    await hangOn(1000);
    await hangOn(1001);
    await db.exec('BEGIN');
    await apply(migrations.find((each) => each.version.startsWith('0038'))!.file);
    await db.exec('COMMIT');
    await hangOn(1002);
});
afterAll(() => db.close());

it.each(['message_attachments', 'message_reactions', 'message_acknowledgements'])('gives %s the conversation their message is in', async (table) => {
    expect(await threadsOf(table)).toEqual([
        { message_id: id(1000), thread_id: ONE },
        { message_id: id(1001), thread_id: OTHER },
        { message_id: id(1002), thread_id: OTHER },
    ]);
});
