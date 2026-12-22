import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { baseOf, unitPrecision, type BasePart } from '@family-organizer/data/chores/settlement';
import { listMigrations } from '@/db/migrate.mjs';

// Migration 0020 on a database with settlements in it, as staging has: each becomes one part over its whole period,
// and its base comes to exactly what it did.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ELI = id(2);
const migrations = listMigrations() as Array<{ version: string; file: string }>;
let db: PGlite;

beforeAll(async () => {
    db = new PGlite();
    for (const migration of migrations.filter((each) => each.version < '0020')) await db.exec(readFileSync(migration.file, 'utf8'));
    await db.query(`INSERT INTO family_members (id, name, role, sort_order) VALUES ($1, 'Eli', 'child', 0)`, [ELI]);
    await db.query(`INSERT INTO allowance_terms (id, family_member_id, version, effective_from, amount, unit, created_at, request_id) VALUES ($1, $3, 1, '2026-01-01', 10, 'GBP', now(), $1), ($2, $3, 2, '2026-06-01', NULL, NULL, now(), $2)`, [id(31), id(32), ELI]);
    const settle = (n: number, outcome: string, unit: string | null, amount: number | null, terms: string | null, fraction: number | null) =>
        db.query(
            `INSERT INTO allowance_settlements (id, family_member_id, period_start, period_end, revision, outcome, unit, allowance_amount, terms_id, cycle_fraction, total_weight, completed_weight, entitlement, paid, created_at, request_id)
             VALUES ($1, $2, $3, $4, 0, $5, $6, $7, $8, $9, 7, 7, '{}', '{}', now(), $1)`,
            [id(100 + n), ELI, `2026-0${n}-01`, `2026-0${n}-07`, outcome, unit, amount, terms, fraction]
        );
    await settle(1, 'paid', 'gbp', 10, id(31), 1);
    // Three sevenths of £10, as it was rounded.
    await settle(2, 'paid', 'GBP', 4.29, id(31), 3 / 7);
    // Paid at £8 before the first terms on record said £10.
    await settle(3, 'skipped', 'GBP', 8, id(31), 1);
    await settle(4, 'paid', null, 0, id(32), 1);
    await settle(5, 'paid', 'GBP', 6, null, null);
    await settle(6, 'legacy', 'GBP', null, null, null);
    await db.exec(readFileSync(migrations.find((each) => each.version.startsWith('0020'))!.file, 'utf8'));
});
afterAll(() => db.close());

it('still refuses a settlement that does not say what it was worked out from', async () => {
    await expect(db.query(`UPDATE allowance_settlements SET base_parts = NULL WHERE outcome = 'paid'`)).rejects.toThrow(/allowance_settlements_inputs/);
    await expect(db.query(`UPDATE allowance_settlements SET base_parts = '{}' WHERE outcome = 'paid'`)).rejects.toThrow(/base_parts_check/);
});

it('keeps every base, with the rate of its terms where that is what it was paid at', async () => {
    const { rows } = await db.query<{ base_parts: BasePart[] | null }>(`SELECT base_parts FROM allowance_settlements ORDER BY period_start`);
    const settled = rows.map((row) => row.base_parts);
    const whole = (n: number) => ({ firstDay: `2026-0${n}-01`, lastDay: `2026-0${n}-07` });
    expect(settled).toEqual([
        [{ termsId: id(31), ...whole(1), amount: 10, unit: 'GBP', fraction: 1 }],
        [{ termsId: id(31), ...whole(2), amount: 10, unit: 'GBP', fraction: 3 / 7 }],
        [{ termsId: id(31), ...whole(3), amount: 8, unit: 'GBP', fraction: 1 }],
        [{ termsId: id(32), ...whole(4), amount: null, unit: null, fraction: 1 }],
        [{ termsId: null, ...whole(5), amount: 6, unit: 'GBP', fraction: 1 }],
        null,
    ]);
    expect(settled.map((parts) => baseOf(parts ?? [], (unit) => unitPrecision(unit)).amounts)).toEqual([{ GBP: 10 }, { GBP: 4.29 }, { GBP: 8 }, {}, { GBP: 6 }, {}]);
});
