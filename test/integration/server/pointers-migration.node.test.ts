import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { listMigrations } from '@/db/migrate.mjs';

// Migration 0037 on a database with old discussions in it, as both servers have: every one keeps its people and its
// messages, and each message says what the discussion was about.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [DANA, ELI, FAY] = [id(1), id(2), id(3)];
const [BIOLOGY, GONE] = [id(20), id(21)];
const migrations = listMigrations() as Array<{ version: string; file: string }>;
const apply = async (file: string) => db.exec(readFileSync(file, 'utf8'));
let db: PGlite;

const THREADS: Array<{ n: number; type?: string; domain?: string; entity?: string; title: string; people: string[] }> = [
    { n: 100, type: 'family', title: 'Family', people: [DANA, ELI, FAY] },
    { n: 101, domain: 'tasks', entity: 'tasks-board', title: 'About tasks', people: [DANA, ELI] },
    { n: 102, domain: 'chores', entity: 'chores-board', title: 'About chores', people: [DANA, ELI, FAY] },
    { n: 103, domain: 'calendar', entity: 'calendar-board', title: 'Family Calendar', people: [DANA] },
    { n: 104, domain: 'finance', entity: 'finance-board', title: 'Family Finance', people: [DANA, FAY] },
    { n: 105, domain: 'tasks', entity: `task-series:${BIOLOGY}`, title: 'Task Series Discussion', people: [DANA, ELI] },
    { n: 106, domain: 'tasks', entity: `task-series:${GONE}`, title: 'Old math', people: [DANA, ELI] },
    { n: 107, domain: 'chores', entity: id(30), title: 'Piano', people: [DANA, FAY] },
];
const held = async () => ({
    people: (await db.query(`SELECT thread_id, family_member_id, member_role, last_read_at FROM message_thread_members ORDER BY 1, 2`)).rows,
    messages: (await db.query(`SELECT id, thread_id, author_id, body, created_at, updated_at, edited_at, deleted_at FROM messages ORDER BY id`)).rows,
    threads: (await db.query(`SELECT id, title, latest_message_at, latest_message_preview, updated_at FROM message_threads ORDER BY id`)).rows,
});
let before: Awaited<ReturnType<typeof held>>;

beforeAll(async () => {
    db = new PGlite();
    for (const migration of migrations.filter((each) => each.version < '0037')) await apply(migration.file);
    for (const [who, index] of [DANA, ELI, FAY].map((id, place) => [id, place] as const)) await db.query(`INSERT INTO family_members (id, name, role, sort_order) VALUES ($1, $2, $3, $4)`, [who, `Person ${index}`, index ? 'child' : 'parent', index]);
    await db.query(`INSERT INTO task_series (id, name) VALUES ($1, 'Biology')`, [BIOLOGY]);
    for (const { n, type = 'linked', domain = null, entity = null, title, people } of THREADS) {
        await db.query(`INSERT INTO message_threads (id, thread_type, visibility, thread_key, title, linked_domain, linked_entity_id, latest_message_preview) VALUES ($1, $2, 'members', $3, $4, $5, $6, 'Hello')`, [id(n), type, type === 'linked' ? `linked:${domain}:${entity}` : type, title, domain, entity]);
        for (const who of people) await db.query(`INSERT INTO message_thread_members (thread_id, family_member_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [id(n), who]);
        await db.query(`INSERT INTO messages (id, thread_id, author_id, body) VALUES ($1, $2, $3, 'Hello')`, [id(n * 10), id(n), DANA]);
    }
    // One deleted, which is about nothing any more, and one that only says what was done.
    await db.query(`INSERT INTO messages (id, thread_id, author_id, body, deleted_at) VALUES ($1, $2, $3, '', now())`, [id(1019), id(101), ELI]);
    await db.query(`INSERT INTO messages (id, thread_id, author_id, body, is_system) VALUES ($1, $2, $3, 'added Fay', true)`, [id(1018), id(101), DANA]);
    before = await held();
    await apply(migrations.find((each) => each.version.startsWith('0037'))!.file);
});
afterAll(() => db.close());

it('leaves every discussion its people and its messages, word for word, with nothing newly unread', async () => {
    expect(before.messages).toHaveLength(10);
    expect(await held()).toEqual(before);
});

it('makes a group of each, and has each message say what the discussion was about', async () => {
    const { rows } = await db.query(`SELECT m.id, t.thread_type AS type, t.thread_key AS key, about, about_name AS name, about_within AS within FROM messages m JOIN message_threads t ON t.id = m.thread_id ORDER BY m.id`);
    const group = (n: number) => ({ type: 'group', key: `group:${id(n)}` });
    const nothing = { about: null, name: null, within: [] };
    expect(rows).toEqual([
        { id: id(1000), type: 'family', key: 'family', ...nothing },
        { id: id(1010), ...group(101), about: 'all:tasks', name: 'All task series', within: [] },
        { id: id(1018), ...group(101), ...nothing },
        { id: id(1019), ...group(101), ...nothing },
        { id: id(1020), ...group(102), about: 'all:chores', name: 'All chores', within: [] },
        { id: id(1030), ...group(103), about: 'all:calendar', name: 'The calendar', within: [] },
        { id: id(1040), ...group(104), about: 'all:money', name: 'All money', within: [] },
        { id: id(1050), ...group(105), about: `series:${BIOLOGY}`, name: 'Biology', within: ['all:tasks'] },
        { id: id(1060), ...group(106), about: `series:${GONE}`, name: 'Old math', within: ['all:tasks'] },
        { id: id(1070), ...group(107), ...nothing },
    ]);
});
