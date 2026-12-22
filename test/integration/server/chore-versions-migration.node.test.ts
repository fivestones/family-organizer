import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { listMigrations } from '@/db/migrate.mjs';

// Migration 0021 on a database with chores in it, as staging has: each becomes one version from its start, and a pause
// or an end that had cut its rule short gives the rule back.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [ELI, FAY] = [id(2), id(3)];
const migrations = listMigrations() as Array<{ version: string; file: string }>;
let db: PGlite;

beforeAll(async () => {
    db = new PGlite();
    for (const migration of migrations.filter((each) => each.version < '0021')) await db.exec(readFileSync(migration.file, 'utf8'));
    await db.query(`INSERT INTO family_members (id, name, role, sort_order) VALUES ($1, 'Eli', 'child', 0), ($2, 'Fay', 'child', 1)`, [ELI, FAY]);
    const chore = (n: number, rrule: string | null, pause: Record<string, unknown> | null) =>
        db.query(`INSERT INTO chores (id, title, start_date, rrule, pause_state, weight, created_at) VALUES ($1, 'Job', '2026-03-02', $2, $3, 2, '2026-03-01T00:00:00Z')`, [id(10 + n), rrule, pause]);
    const cut = (more: Record<string, unknown>) => ({ mode: 'open-ended', pauseStartDate: '2026-04-06', generatedExdates: [], createdAt: '2026-04-01T09:00:00Z', originalEndCondition: { type: 'none' }, ...more });
    await chore(0, 'FREQ=DAILY', null);
    await chore(1, 'RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20260405', cut({ intent: 'vacation' }));
    await chore(2, 'FREQ=WEEKLY;UNTIL=20260405;BYDAY=MO', cut({ originalEndCondition: { type: 'until', value: '20260831' } }));
    await chore(3, 'FREQ=DAILY;UNTIL=20260405', cut({ intent: 'ended', originalEndCondition: { type: 'count', count: 90 } }));
    await chore(4, 'FREQ=DAILY;UNTIL=20260301', cut({ intent: 'ended', pauseStartDate: '2026-03-02' }));
    await chore(5, 'FREQ=DAILY;UNTIL=20260831', { mode: 'bounded', intent: 'vacation', pauseStartDate: '2026-04-06', resumeOnDate: '2026-04-13', generatedExdates: ['2026-04-06'], createdAt: '2026-04-01T09:00:00Z', originalEndCondition: { type: 'none' } });
    // A rotation, in an order that is not the family's.
    await db.query(`UPDATE chores SET rotation_type = 'weekly' WHERE id = $1`, [id(10)]);
    await db.query(`INSERT INTO chore_assignees (chore_id, family_member_id, position) VALUES ($1, $2, 1), ($1, $3, 0)`, [id(10), ELI, FAY]);
    await db.exec(readFileSync(migrations.find((each) => each.version.startsWith('0021'))!.file, 'utf8'));
});
afterAll(() => db.close());

const versionsOf = async (n: number) =>
    (await db.query<Record<string, any>>(`SELECT effective_from::text AS "from", start_date::text AS starts, rrule, is_ended AS ended FROM chore_versions WHERE chore_id = $1 ORDER BY effective_from`, [id(10 + n)])).rows;
const pauseOf = async (n: number) => (await db.query<{ pause_state: any }>(`SELECT pause_state FROM chores WHERE id = $1`, [id(10 + n)])).rows[0]!.pause_state;
const first = (rrule: string, ended = false) => ({ from: '2026-03-02', starts: '2026-03-02', rrule, ended });

it('makes a chore its own first version, with its people in the order of their rotation', async () => {
    expect(await versionsOf(0)).toEqual([first('FREQ=DAILY')]);
    const { rows } = await db.query(`SELECT assignee_ids, rotation_type, reward_type, weight, changed_by FROM chore_versions WHERE chore_id = $1`, [id(10)]);
    expect(rows).toEqual([{ assignee_ids: [FAY, ELI], rotation_type: 'weekly', reward_type: 'weight', weight: 2, changed_by: null }]);
});

it('gives a rule cut short by a pause its own finish back, and keeps the pause', async () => {
    expect(await versionsOf(1)).toEqual([first('RRULE:FREQ=WEEKLY;BYDAY=MO')]);
    expect(await versionsOf(2)).toEqual([first('FREQ=WEEKLY;BYDAY=MO;UNTIL=20260831')]);
    for (const n of [1, 2]) {
        expect(await pauseOf(n)).toMatchObject({ mode: 'open-ended', pauseStartDate: '2026-04-06' });
        expect(await pauseOf(n)).not.toHaveProperty('intent');
    }
});

it('makes an end a version of its own, or of the first when the chore never ran', async () => {
    expect(await versionsOf(3)).toEqual([first('FREQ=DAILY;COUNT=90'), { from: '2026-04-06', starts: null, rrule: null, ended: true }]);
    expect(await versionsOf(4)).toEqual([first('FREQ=DAILY', true)]);
    expect([await pauseOf(3), await pauseOf(4)]).toEqual([null, null]);
});

it('leaves a pause with a day to come back, and the rule under it, alone', async () => {
    expect(await versionsOf(5)).toEqual([first('FREQ=DAILY;UNTIL=20260831')]);
    expect(await pauseOf(5)).toMatchObject({ mode: 'bounded', resumeOnDate: '2026-04-13' });
});
