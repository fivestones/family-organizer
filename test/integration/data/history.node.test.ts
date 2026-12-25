import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Principal } from '@family-organizer/data';
import { readHistory, toHistory } from '@family-organizer/data/history/reads';
import { household, type Household } from '@/test/utils/data-area';
import { DANA, ELI, FAY, seedFamily } from '@/test/utils/family-fixture';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';

// The family's history on a device: a page of entries from either end, each with who did it, whom it touched,
// its files and the message it records.

const parent: Principal = { type: 'parent', familyMemberId: DANA };
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const THREAD = id(400);
const MESSAGE = id(401);

let server: TestDatabase;
let home: Household;
beforeEach(async () => {
    server = await createTestDatabase();
    await seedFamily(server);
    await server.sql.query(`INSERT INTO message_threads (id, thread_type, visibility, thread_key, title) VALUES ($1, 'group', 'members', 'group:history-test', 'Trip')`, [THREAD]);
    await server.sql.query(`INSERT INTO messages (id, thread_id, author_id, body, created_at) VALUES ($1, $2, $3, 'We leave at nine', '2026-03-09T09:00:00Z')`, [MESSAGE, THREAD, FAY]);
    await server.sql.query(`INSERT INTO message_attachments (id, message_id, name, type, url) VALUES ($1, $2, 'map.png', 'image/png', '/files/general/map.png')`, [id(402), MESSAGE]);
    await server.sql.query(
        `INSERT INTO history_events (id, occurred_at, domain, action_type, summary, source, actor_id, message_id, metadata) VALUES
            ($1, '2026-03-09T08:00:00Z', 'chores', 'chore_completed', 'Checked off a chore', 'manual', $4, NULL, '{"note":"done early"}'),
            ($2, '2026-03-09T09:00:00Z', 'messages', 'message_sent', 'Sent a message', 'manual', $5, $6, '{}'),
            ($3, '2026-03-09T10:00:00Z', 'calendar', 'calendar_event_created', 'Created event', 'apple_sync', NULL, NULL, '{}')`,
        [id(501), id(502), id(503), ELI, FAY, MESSAGE]
    );
    await server.sql.query(`INSERT INTO history_event_members (history_event_id, family_member_id) VALUES ($1, $2), ($1, $3)`, [id(501), ELI, FAY]);
    await server.sql.query(`INSERT INTO history_event_attachments (id, history_event_id, name, type, url) VALUES ($1, $2, 'proof.jpg', 'image/jpeg', '/files/general/proof.jpg')`, [id(504), id(501)]);
    home = household(() => server);
});
afterEach(async () => {
    await home.close();
    await server.close();
});

describe('the history', () => {
    it('reads a page from either end, each entry with its people, files and message', async () => {
        const device = await home.deviceFor(parent);
        const newest = toHistory(await readHistory(device.device.db, { limit: 2, newestFirst: true }));
        expect(newest.map((event) => event.id)).toEqual([id(503), id(502)]);
        expect(newest[0]).toMatchObject({ source: 'apple_sync', actor: null, affectedFamilyMembers: [], message: null });
        expect(newest[1]?.message).toMatchObject({ body: 'We leave at nine', author: { id: FAY }, attachments: [{ name: 'map.png' }] });

        const [oldest] = toHistory(await readHistory(device.device.db, { limit: 1, newestFirst: false }));
        expect(oldest).toMatchObject({ id: id(501), actor: { id: ELI }, metadata: { note: 'done early' }, attachments: [{ name: 'proof.jpg' }] });
        expect(oldest?.affectedFamilyMembers.map((member) => member.id)).toEqual([ELI, FAY]);
    });

    it('reads what happened to one task, or to one series, and nothing else', async () => {
        const [SERIES, TASK, OTHER] = [id(601), id(602), id(603)];
        await server.sql.query(`INSERT INTO task_series (id, name) VALUES ($1, 'Reading')`, [SERIES]);
        await server.sql.query(`INSERT INTO tasks (id, task_series_id, title, sort_order) VALUES ($1, $3, 'Page one', 0), ($2, $3, 'Page two', 1)`, [TASK, OTHER, SERIES]);
        await server.sql.query(
            `INSERT INTO history_events (id, occurred_at, domain, action_type, summary, source, actor_id, task_series_id, task_id, metadata) VALUES
                ($1, '2026-03-09T11:00:00Z', 'tasks', 'task_progress_updated', 'Moved page one', 'manual', $3, $4, $5, '{}'),
                ($2, '2026-03-09T12:00:00Z', 'tasks', 'task_progress_updated', 'Moved page two', 'manual', $3, $4, $6, '{}')`,
            [id(611), id(612), ELI, SERIES, TASK, OTHER]
        );
        const { db } = (await home.deviceFor(parent)).device;
        const page = { limit: 10, newestFirst: true };
        expect(toHistory(await readHistory(db, { ...page, taskSeriesId: SERIES })).map((event) => event.id)).toEqual([id(612), id(611)]);
        expect(toHistory(await readHistory(db, { ...page, taskId: TASK })).map((event) => event.id)).toEqual([id(611)]);
        expect(toHistory(await readHistory(db, page))).toHaveLength(5);
    });
});
