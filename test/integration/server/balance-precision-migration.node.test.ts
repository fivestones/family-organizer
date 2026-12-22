import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { unitPrecision } from '@family-organizer/data/chores/settlement';
import { listMigrations } from '@/db/migrate.mjs';
import { ELI, seedFamily } from '@/test/utils/family-fixture';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';

// Migration 0019 on a database that already holds money, as staging does: each balance goes to its unit's precision,
// by the same rule the server writes with.

const MIGRATION = readFileSync(listMigrations().find((migration: { version: string }) => migration.version.startsWith('0019'))!.file, 'utf8');
const ENVELOPE = '00000000-0000-4000-8000-000000000070';

let database: TestDatabase;
beforeEach(async () => {
    database = await createTestDatabase();
    await seedFamily(database);
    await database.sql.query(`INSERT INTO allowance_envelopes (id, family_member_id, name) VALUES ($1, $2, 'Savings')`, [ENVELOPE, ELI]);
});
afterEach(() => database.close());

const hold = (currency: string, amount: number) => database.sql.query(`INSERT INTO envelope_balances (envelope_id, currency, amount) VALUES ($1, $2, $3)`, [ENVELOPE, currency, amount]);
const holds = async () => Object.fromEntries((await database.sql.query<{ currency: string; amount: number }>(`SELECT currency, amount FROM envelope_balances ORDER BY currency`)).rows.map((row) => [row.currency, row.amount]));

describe('migration 0019', () => {
    it('drops the tail of a sum, a fraction of a cent, and a balance that was only a tail', async () => {
        await hold('AUD', 6.06 + 7.57);
        await hold('NPR', 3.3333333);
        await hold('GBP', -2.675);
        await hold('EUR', 1.1e-16);
        await hold('USD', 20);

        await database.sql.exec(MIGRATION);
        expect(await holds()).toEqual({ AUD: 13.63, GBP: -2.68, NPR: 3.33, USD: 20 });

        await database.sql.exec(MIGRATION);
        expect(await holds()).toEqual({ AUD: 13.63, GBP: -2.68, NPR: 3.33, USD: 20 });
    });

    it('goes by the family\'s own units, and leaves halves of one counted in wholes', async () => {
        await database.sql.exec(`
            INSERT INTO unit_definitions (id, code, name, symbol, is_monetary, decimal_places) VALUES
                (gen_random_uuid(), 'STARS', 'Stars', '⭐', false, NULL),
                (gen_random_uuid(), 'HRS', 'Hours', 'h', false, 1),
                (gen_random_uuid(), 'USD', 'US Dollar', '$', true, NULL);
        `);
        await hold('STARS', 1.5);
        await hold('HRS', 2.4999999999999996);
        await hold('USD', 0.1 + 0.2);

        await database.sql.exec(MIGRATION);
        expect(await holds()).toEqual({ HRS: 2.5, STARS: 1.5, USD: 0.3 });
    });

    it('counts every currency to as many places as the server does', async () => {
        const currencies = Intl.supportedValuesOf('currency');
        for (const currency of currencies) await hold(currency, 1 + 1e-10);
        // What each comes to says nothing of its places, so the rule is asked for them directly.
        const places = /coalesce\([\s\S]*?\) AS places/.exec(MIGRATION)![0];
        const { rows } = await database.sql.query<{ currency: string; places: number }>(`SELECT b.currency, ${places} FROM envelope_balances b LEFT JOIN unit_definitions u ON upper(trim(u.code)) = upper(trim(b.currency))`);
        expect(rows).toHaveLength(currencies.length);
        for (const row of rows) expect([row.currency, row.places]).toEqual([row.currency, unitPrecision(row.currency)]);
    });
});
