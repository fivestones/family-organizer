import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    allowancePeriodDetails,
    ensureFirstEnvelope,
    markCompletionsPaid,
    requestFinance,
    type AllowancePayoutResult,
    type Principal,
} from '@family-organizer/data';
import { readAllowanceBoard, toAllowanceBoard, type AllowanceBoard } from '@family-organizer/data/chores/allowance-board';
import { WriteRefusedError } from '@family-organizer/data/powersync/mutate';
import type { TestDevice } from '@/test/utils/device';
import { household, type Household } from '@/test/utils/data-area';
import { DANA, DISHES, ELI, FAY, LAUNDRY, seedFamily } from '@/test/utils/family-fixture';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';

// Allowance distribution on a device: what it works periods out from, skipping a period, and paying one through
// the real finance route, which marks what it paid for.

const parent: Principal = { type: 'parent', familyMemberId: DANA };
const eli: Principal = { type: 'kid', familyMemberId: ELI };
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

let server: TestDatabase;
let home: Household;
beforeEach(async () => {
    server = await createTestDatabase();
    await seedFamily(server);
    await server.sql.query(`UPDATE chores SET weight = 1 WHERE id = $1`, [DISHES]);
    await server.sql.query(
        `INSERT INTO chore_completions (id, chore_id, completed_by, date_due, completed_at, allowance_awarded) VALUES
            ($1, $5, $7, '2026-03-02', '2026-03-02T08:00:00Z', true),
            ($2, $5, $7, '2026-03-09', '2026-03-09T08:00:00Z', false),
            ($3, $5, $7, '2026-03-10', NULL, false),
            ($4, $6, $8, '2026-03-09', '2026-03-09T09:00:00Z', false)`,
        [id(61), id(62), id(63), id(64), DISHES, LAUNDRY, ELI, FAY]
    );
    home = household(() => server);
});
afterEach(async () => {
    await home.close();
    await server.close();
});

const onServer = async <Row = Record<string, any>>(text: string, params: unknown[] = []) => (await server.sql.query<Row>(text, params as any[])).rows;
const boardOn = async (device: TestDevice): Promise<AllowanceBoard> => toAllowanceBoard(await readAllowanceBoard(device.device.db));

describe('allowance distribution', () => {
    it('works from every chore, the completions not yet paid for, and the last day each member was paid for', async () => {
        const device = await home.deviceFor(parent);
        const board = await boardOn(device);
        expect(board.chores.map((chore) => chore.id)).toEqual([DISHES, LAUNDRY]);
        expect(board.unpaidCompletions.map((completion) => completion.id)).toEqual([id(62), id(64), id(63)]);
        expect(board.lastPaidDayByMember).toEqual({ [ELI]: '2026-03-02' });
    });

    it('skips a period by marking what it would have paid for, which a kid may not do', async () => {
        const device = await home.deviceFor(parent);
        await markCompletionsPaid([id(62), id(63)]);
        expect(await home.sync(device)).toEqual([{ ok: true }]);
        expect(await onServer(`SELECT id FROM chore_completions WHERE allowance_awarded ORDER BY id`)).toEqual([{ id: id(61) }, { id: id(62) }, { id: id(63) }]);

        await home.deviceFor(eli);
        await expect(markCompletionsPaid([id(64)])).rejects.toBeInstanceOf(WriteRefusedError);
    });

    it('pays a period through the finance route, which marks its completions paid and writes the ledger', async () => {
        const device = await home.deviceFor(parent, { online: true });
        await ensureFirstEnvelope(ELI);
        const board = await boardOn(device);
        const start = new Date('2026-03-09T00:00:00Z');
        const end = new Date('2026-03-15T00:00:00Z');
        const period = allowancePeriodDetails(
            ELI,
            start,
            end,
            10,
            board.chores,
            board.unpaidCompletions.filter((completion) => completion.completedBy === ELI)
        );
        expect(period).toMatchObject({ totalWeight: 7, completedWeight: 1, completionsToMark: [id(62), id(63)] });

        const result = await requestFinance<AllowancePayoutResult>({
            operation: 'allowance-payout',
            memberId: ELI,
            primaryCurrency: 'USD',
            periods: [{ id: period.id, periodStartDate: start, periodEndDate: end, amount: Number(period.calculatedAmount.toFixed(2)), completionsToMark: period.completionsToMark }],
        });
        expect(result.processedPeriodIds).toEqual([period.id]);
        expect(await onServer(`SELECT id FROM chore_completions WHERE allowance_awarded ORDER BY id`)).toEqual([{ id: id(61) }, { id: id(62) }, { id: id(63) }]);
        expect(await onServer(`SELECT amount, currency FROM allowance_transactions WHERE transaction_type <> 'init'`)).toEqual([{ amount: 1.43, currency: 'USD' }]);

        await home.sync(device);
        expect((await boardOn(device)).unpaidCompletions.map((completion) => completion.id)).toEqual([id(64)]);
    });
});
