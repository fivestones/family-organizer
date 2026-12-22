import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { listMigrations } from '@/db/migrate.mjs';

// Migration 0022 on a database with time off in it, as staging has: what was a row for each chore is one time off with
// its chores, and each still goes to the next in the rotation. 0023 then lets one repeat, which none of them does.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [ELI, FAY, TRIP, EXAMS] = [id(2), id(3), id(20), id(21)];
const migrations = listMigrations() as Array<{ version: string; file: string }>;
let db: PGlite;

beforeAll(async () => {
    db = new PGlite();
    for (const migration of migrations.filter((each) => each.version < '0022')) await db.exec(readFileSync(migration.file, 'utf8'));
    await db.query(`INSERT INTO family_members (id, name, role, sort_order) VALUES ($1, 'Eli', 'child', 0), ($2, 'Fay', 'child', 1)`, [ELI, FAY]);
    await db.query(`INSERT INTO chores (id, title) VALUES ($1, 'Pans'), ($2, 'Cat')`, [id(10), id(11)]);
    const row = (n: number, group: string, chore: number, person: string, first: string, back: string) =>
        db.query(`INSERT INTO chore_time_off (id, group_id, chore_id, family_member_id, first_day, return_day) VALUES ($1, $2, $3, $4, $5, $6)`, [id(n), group, id(chore), person, first, back]);
    await row(30, TRIP, 10, ELI, '2026-04-16', '2026-04-19');
    await row(31, TRIP, 11, ELI, '2026-04-16', '2026-04-19');
    await row(32, EXAMS, 10, FAY, '2026-03-15', '2026-03-20');
    await db.exec(readFileSync(migrations.find((each) => each.version.startsWith('0022'))!.file, 'utf8'));
});
afterAll(() => db.close());

it('makes each group one time off, of the chores that were in it', async () => {
    expect((await db.query(`SELECT id, family_member_id, first_day::text, return_day::text, every_chore, cover_by, owes_from FROM time_off ORDER BY first_day`)).rows).toEqual([
        { id: EXAMS, family_member_id: FAY, first_day: '2026-03-15', return_day: '2026-03-20', every_chore: false, cover_by: null, owes_from: null },
        { id: TRIP, family_member_id: ELI, first_day: '2026-04-16', return_day: '2026-04-19', every_chore: false, cover_by: null, owes_from: null },
    ]);
    expect((await db.query(`SELECT time_off_id, chore_id, cover, cover_by, days FROM time_off_jobs ORDER BY time_off_id, chore_id`)).rows).toEqual([
        { time_off_id: TRIP, chore_id: id(10), cover: 'rotation', cover_by: null, days: {} },
        { time_off_id: TRIP, chore_id: id(11), cover: 'rotation', cover_by: null, days: {} },
        { time_off_id: EXAMS, chore_id: id(10), cover: 'rotation', cover_by: null, days: {} },
    ]);
    expect((await db.query(`SELECT to_regclass('chore_time_off') AS old`)).rows).toEqual([{ old: null }]);
});

it('leaves it on its days alone when time off can repeat', async () => {
    await db.exec(readFileSync(migrations.find((each) => each.version.startsWith('0023'))!.file, 'utf8'));
    expect((await db.query(`SELECT id, repeat_weeks, days_here, last_day, from_afternoon FROM time_off ORDER BY first_day`)).rows).toEqual(
        [EXAMS, TRIP].map((each) => ({ id: each, repeat_weeks: null, days_here: [], last_day: null, from_afternoon: false }))
    );
    await expect(db.query(`UPDATE time_off SET repeat_weeks = 5`)).rejects.toThrow(/check/);
});

it('refuses a cover that says two things, or a list of days that is not one', async () => {
    const insert = (cover: string | null, by: string | null, days: string) => db.query(`INSERT INTO time_off_jobs (time_off_id, chore_id, cover, cover_by, days) VALUES ($1, $2, $3, $4, $5)`, [EXAMS, id(11), cover, by, days]);
    await expect(insert('rotation', ELI, '{}')).rejects.toThrow(/check/);
    await expect(insert(null, ELI, '{}')).rejects.toThrow(/check/);
    await expect(insert('none', null, '[]')).rejects.toThrow(/check/);
    await insert('person', ELI, `{"2026-03-16": "${ELI}", "2026-03-17": "${FAY}"}`);
    await db.query(`DELETE FROM family_members WHERE id = $1`, [ELI]);
    // Eli's own time off goes too. Fay's keeps the chore, with no one named for it.
    expect((await db.query(`SELECT time_off_id, cover, cover_by, days FROM time_off_jobs WHERE chore_id = $1`, [id(11)])).rows).toEqual([
        { time_off_id: EXAMS, cover: 'person', cover_by: null, days: { '2026-03-16': null, '2026-03-17': FAY } },
    ]);
});
