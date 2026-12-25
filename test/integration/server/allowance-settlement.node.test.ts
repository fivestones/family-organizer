import { randomUUID } from 'crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AllowanceSettlementPeriod, AllowanceSettlementResult, FinanceRequest } from '@family-organizer/data/finance/types';
import type { Principal } from '@family-organizer/data';
import { POST } from '@/app/api/finance/mutations/route';
import { createAllowanceDistributionTransactionId, createAllowanceSettlementTransactionId } from '@/lib/allowance-distribution-key';
import { executeFinanceRequest, FinanceError } from '@/lib/server/finance';
import { createSession } from '@/lib/server/sessions';
import { choresSql } from '@/test/utils/chore-seed';
import { DANA, deviceRequest, ELI, FAY, seedFamily } from '@/test/utils/family-fixture';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';

// Settling allowance periods on the server, on the Bristol walkthrough's figures with the test family: Eli is paid
// £5 a week from Monday 2 November 2026 for feeding the cat every day and folding towels on Mondays, and a sweep on
// the 4th is up for grabs for £2. The server works every period out again from its own rows before it pays.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const CAT = id(20);
const TOWELS = id(21);
const SWEEP = id(22);
const STARS_JOB = id(23);
const TUESDAY_AFTER = new Date('2026-11-10T12:00:00.000Z');
const PARENT: Principal = { type: 'parent', familyMemberId: DANA };
const ELI_HIMSELF: Principal = { type: 'kid', familyMemberId: ELI };
const WEEK = { periodStart: '2026-11-02', periodEnd: '2026-11-08' } as const;

let database: TestDatabase;
let completionNumber = 100;
beforeEach(async () => {
    database = await createTestDatabase();
    await seedFamily(database);
    completionNumber = 100;
    await database.sql.query(
        `INSERT INTO allowance_terms (id, family_member_id, version, effective_from, amount, unit, rrule, start_date, payout_delay_days, created_at, request_id) SELECT gen_random_uuid(), id, 1, '2026-11-02', 5, 'GBP', 'FREQ=WEEKLY;BYDAY=MO', '2026-11-02', 0, now(), gen_random_uuid() FROM family_members WHERE id IN ($1, $2)`,
        [ELI, FAY]
    );
    await database.sql.query(
        choresSql([
            { id: CAT, title: 'Cat', startDate: '2026-11-02', rrule: 'FREQ=DAILY', people: [ELI], weight: 1 },
            { id: TOWELS, title: 'Towels', startDate: '2026-11-02', rrule: 'FREQ=WEEKLY;BYDAY=MO', people: [ELI], weight: 1 },
            { id: SWEEP, title: 'Sweep', startDate: '2026-11-04', people: [ELI, FAY], upForGrabs: true, reward: { amount: 2, currency: 'GBP' } },
        ])
    );
});
afterEach(() => database.close());

const ask = <Result = unknown>(principal: Principal, request: FinanceRequest, at = TUESDAY_AFTER) => executeFinanceRequest(database.db, principal, { requestId: randomUUID(), ...request } as FinanceRequest, at) as Promise<Result>;
const rows = async <T = Record<string, any>>(text: string, params: unknown[] = []) => (await database.sql.query<T>(text, params as any[])).rows;

async function done(choreId: string, by: string, day: string, at = `${day}T08:00:00.000Z`): Promise<string> {
    const completionId = id(completionNumber++);
    await database.sql.query(`INSERT INTO chore_completions (id, chore_id, completed_by, date_due, completed_at) VALUES ($1, $2, $3, $4, $5)`, [completionId, choreId, by, day, at]);
    return completionId;
}

/** Eli's first week as he did it: the cat every day but Thursday, towels, and the sweep. */
async function elisWeek() {
    for (const day of ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-06', '2026-11-07', '2026-11-08']) await done(CAT, ELI, day);
    await done(TOWELS, ELI, '2026-11-02');
    return done(SWEEP, ELI, '2026-11-04', '2026-11-04T16:00:00.000Z');
}

const settle = (periods: Array<Partial<AllowanceSettlementPeriod>>, requestId = id(900 + completionNumber++), memberId = ELI, principal: Principal = PARENT) =>
    ask<AllowanceSettlementResult>(principal, {
        operation: 'allowance-settle',
        memberId,
        requestId,
        periods: periods.map((period) => ({ ...WEEK, basis: -1, expected: {}, outcome: 'paid', ...period })) as AllowanceSettlementPeriod[],
    });

/** Asks, expecting to be turned down with a reason, and that nothing at all was written. */
async function refused(request: () => Promise<unknown>, status: number, message?: string | RegExp, code?: string) {
    const before = await everything();
    const error = await request().then(
        () => null,
        (thrown) => thrown
    );
    expect(error).toBeInstanceOf(FinanceError);
    expect((error as FinanceError).status).toBe(status);
    if (message) expect((error as FinanceError).message).toMatch(message);
    if (code) expect((error as FinanceError).code).toBe(code);
    expect(await everything()).toEqual(before);
}
const everything = async () => ({
    ledger: await rows(`SELECT id, amount FROM allowance_transactions ORDER BY id`),
    balances: await rows(`SELECT envelope_id, currency, amount FROM envelope_balances ORDER BY 1, 2`),
    settlements: await rows(`SELECT id FROM allowance_settlements ORDER BY id`),
    rewards: await rows(`SELECT chore_id, family_member_id FROM allowance_reward_payments ORDER BY 1, 2`),
    awarded: await rows(`SELECT id FROM chore_completions WHERE allowance_awarded ORDER BY id`),
    history: await rows(`SELECT count(*)::integer AS n FROM history_events`),
});

const holds = async (memberId: string) =>
    Object.fromEntries(
        (
            await rows(
                `SELECT balance.currency, balance.amount FROM envelope_balances balance JOIN allowance_envelopes envelope ON envelope.id = balance.envelope_id WHERE envelope.family_member_id = $1 ORDER BY 1`,
                [memberId]
            )
        ).map((row) => [row.currency, row.amount])
    );
const ledgerOf = (memberId: string) =>
    rows(
        `SELECT entry.id, entry.transaction_type AS type, entry.amount, entry.currency, entry.description, entry.distribution_key AS key
         FROM allowance_transactions entry JOIN allowance_envelopes envelope ON envelope.id = entry.envelope_id
         WHERE envelope.family_member_id = $1 AND entry.transaction_type <> 'init' ORDER BY entry.created_at, entry.distribution_key NULLS FIRST`,
        [memberId]
    );

describe('settling a period', () => {
    it("pays Eli's week, and puts it right with one correction when Thursday's cat is checked off afterwards", async () => {
        const sweep = await elisWeek();

        const first = await settle([{ expected: { GBP: 6.38 } }], id(800));
        expect(first).toMatchObject({ settled: [{ periodStart: '2026-11-02', revision: 0, outcome: 'paid', paid: { GBP: 6.38 } }], repeated: false, amountsByCurrency: { GBP: 6.38 } });
        expect(await holds(ELI)).toEqual({ GBP: 6.38 });
        expect(await ledgerOf(ELI)).toEqual([
            {
                id: createAllowanceDistributionTransactionId(ELI, '2026-11-02', '2026-11-08', 'GBP'),
                type: 'allowance-distribution',
                amount: 6.38,
                currency: 'GBP',
                description: 'Allowance distribution for period ending 2026-11-08',
                key: `allowance:${ELI}:2026-11-02:2026-11-08:GBP`,
            },
        ]);
        expect(await rows(`SELECT revision, outcome, unit, base_parts, total_weight, completed_weight, entitlement, paid, edited FROM allowance_settlements`)).toEqual([
            { revision: 0, outcome: 'paid', unit: 'GBP', base_parts: [{ termsId: expect.any(String), firstDay: '2026-11-02', lastDay: '2026-11-08', amount: 5, unit: 'GBP', fraction: 1 }], total_weight: 8, completed_weight: 7, entitlement: { GBP: 6.38 }, paid: { GBP: 6.38 }, edited: false },
        ]);
        expect(await rows(`SELECT count(*)::integer AS n, bool_and(done) AS done FROM allowance_settlement_items`)).toEqual([{ n: 8, done: true }]);
        expect(await rows(`SELECT completion_id, family_member_id, amount, unit, transaction_id FROM allowance_reward_payments`)).toEqual([
            { completion_id: sweep, family_member_id: ELI, amount: 2, unit: 'GBP', transaction_id: null },
        ]);
        expect(await rows(`SELECT count(*)::integer AS n FROM chore_completions WHERE NOT allowance_awarded`)).toEqual([{ n: 0 }]);

        // The same request, sent again after its answer was lost, is answered as before and pays nothing more.
        expect(await settle([{ expected: { GBP: 6.38 } }], id(800))).toMatchObject({ repeated: true, amountsByCurrency: { GBP: 6.38 } });
        // A second parent's page from before the first paid is out of date, and is told so.
        await refused(() => settle([{ expected: { GBP: 6.38 } }], id(801)), 409, /settled since\. Refresh/, 'stale');

        const thursday = await done(CAT, ELI, '2026-11-05');
        await refused(() => settle([{ basis: 0, expected: { GBP: 0.5 } }]), 409, /has changed\. Refresh/, 'stale');
        expect(await settle([{ basis: 0, expected: { GBP: 0.62 } }])).toMatchObject({ settled: [{ revision: 1, paid: { GBP: 0.62 } }] });
        expect(await holds(ELI)).toEqual({ GBP: 7 });
        expect((await ledgerOf(ELI)).at(-1)).toEqual({
            id: createAllowanceSettlementTransactionId(`allowance:${ELI}:2026-11-02:2026-11-08:GBP:correction:1`),
            type: 'allowance-distribution',
            amount: 0.62,
            currency: 'GBP',
            description: 'Allowance correction for period ending 2026-11-08',
            key: `allowance:${ELI}:2026-11-02:2026-11-08:GBP:correction:1`,
        });
        expect(await rows(`SELECT allowance_awarded FROM chore_completions WHERE id = $1`, [thursday])).toEqual([{ allowance_awarded: true }]);
        // Nothing is left to put right.
        await refused(() => settle([{ basis: 1, expected: {} }]), 409, /Nothing is owed/);

        // The next week pays its own £4.38, named for its own last day.
        for (const day of ['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-14']) await done(CAT, ELI, day);
        await done(TOWELS, ELI, '2026-11-09');
        const nextWeek = { periodStart: '2026-11-09', periodEnd: '2026-11-15', expected: { GBP: 4.38 } };
        await refused(() => settle([nextWeek]), 409, /can be paid from 2026-11-15/, 'not_due');
        await ask(PARENT, { operation: 'allowance-settle', memberId: ELI, requestId: id(802), periods: [{ ...nextWeek, basis: -1, outcome: 'paid' }] }, new Date('2026-11-16T12:00:00Z'));
        expect(await holds(ELI)).toEqual({ GBP: 11.38 });
        expect((await ledgerOf(ELI)).at(-1)).toMatchObject({ amount: 4.38, description: 'Allowance distribution for period ending 2026-11-15' });
    });

    it('takes money back only when a parent confirms it, and only what is there', async () => {
        await elisWeek();
        await settle([{ expected: { GBP: 6.38 } }]);
        await database.sql.query(`UPDATE chore_completions SET completed_at = NULL WHERE chore_id = $1 AND date_due = '2026-11-08'`, [CAT]);

        await refused(() => settle([{ basis: 0, expected: { GBP: -0.63 } }]), 409, /Confirm taking money back/, 'confirm_debit');
        const envelope = (await rows(`SELECT id FROM allowance_envelopes WHERE family_member_id = $1`, [ELI]))[0].id;
        await ask(PARENT, { operation: 'withdraw', envelopeId: envelope, amount: 6, currency: 'GBP' });
        await refused(() => settle([{ basis: 0, expected: { GBP: -0.63 }, confirmDebit: true }]), 400, 'Insufficient funds. Available: 0.38 GBP.');

        await ask(PARENT, { operation: 'deposit', envelopeId: envelope, amount: 1, currency: 'GBP' });
        await settle([{ basis: 0, expected: { GBP: -0.63 }, confirmDebit: true }]);
        expect(await holds(ELI)).toEqual({ GBP: 0.75 });
        expect((await ledgerOf(ELI)).at(-1)).toMatchObject({ type: 'allowance-withdrawal', amount: -0.63, description: 'Allowance correction for period ending 2026-11-08' });
    });

    it('pays into an envelope that owes money, and only refuses to put it further into debt', async () => {
        await elisWeek();
        const envelope = await ask<string>(PARENT, { operation: 'create-initial', familyMemberId: ELI });
        // A debt brought over from the old app, bigger than the week's pay.
        await database.sql.query(`INSERT INTO allowance_transactions (id, envelope_id, transaction_type, amount, currency, description, created_at) VALUES ($1, $2, 'withdrawal', -10, 'GBP', 'Before the move', now())`, [id(830), envelope]);
        await database.sql.query(`INSERT INTO envelope_balances (envelope_id, currency, amount) VALUES ($1, 'GBP', -10)`, [envelope]);
        await settle([{ expected: { GBP: 6.38 } }]);
        expect(await holds(ELI)).toEqual({ GBP: -3.62 });

        await database.sql.query(`UPDATE chore_completions SET completed_at = NULL WHERE chore_id = $1 AND date_due = '2026-11-08'`, [CAT]);
        await refused(() => settle([{ basis: 0, expected: { GBP: -0.63 }, confirmDebit: true }]), 400, 'Insufficient funds. Available: -3.62 GBP.');
    });

    it("keeps a parent's own amount, and puts it right afterwards by the change in the work alone", async () => {
        await elisWeek();
        await settle([{ expected: { GBP: 6.38 }, amount: 7 }], id(810));
        expect(await rows(`SELECT paid, entitlement, edited FROM allowance_settlements`)).toEqual([{ paid: { GBP: 7 }, entitlement: { GBP: 6.38 }, edited: true }]);
        expect(await settle([{ expected: { GBP: 6.38 }, amount: 7 }], id(810))).toMatchObject({ repeated: true, settled: [{ paid: { GBP: 7 } }] });

        await done(CAT, ELI, '2026-11-05');
        await settle([{ basis: 0, expected: { GBP: 0.62 } }]);
        expect(await holds(ELI)).toEqual({ GBP: 7.62 });
    });

    it('records a skip, which pays nothing and stays closed until a parent reopens it', async () => {
        await elisWeek();
        expect(await settle([{ expected: { GBP: 6.38 }, outcome: 'skipped' }], id(820))).toMatchObject({ settled: [{ outcome: 'skipped', paid: {} }], amountsByCurrency: {} });
        expect(await ledgerOf(ELI)).toEqual([]);
        expect(await rows(`SELECT outcome, paid FROM allowance_settlements`)).toEqual([{ outcome: 'skipped', paid: {} }]);
        expect(await rows(`SELECT action_type, summary FROM history_events WHERE domain = 'finance'`)).toEqual([{ action_type: 'allowance-skipped', summary: "Skipped Eli's allowance, Nov 2 – Nov 8" }]);
        expect(await rows(`SELECT count(*)::integer AS n FROM allowance_reward_payments`)).toEqual([{ n: 0 }]);
        expect(await settle([{ expected: { GBP: 6.38 }, outcome: 'skipped' }], id(820))).toMatchObject({ repeated: true });

        // Work checked off later is shown against what was skipped; paying it is a parent's deliberate choice.
        await done(CAT, ELI, '2026-11-05');
        await settle([{ basis: 0, expected: { GBP: 0.62 } }]);
        expect(await holds(ELI)).toEqual({ GBP: 0.62 });
    });

    it('settles a period with nothing to pay, and makes no ledger row for it', async () => {
        await elisWeek();
        await settle([{ expected: { GBP: 6.38 }, amount: 0 }]);
        expect(await ledgerOf(ELI)).toEqual([]);
        expect(await rows(`SELECT paid, edited FROM allowance_settlements`)).toEqual([{ paid: {}, edited: true }]);
        expect(await rows(`SELECT action_type FROM history_events WHERE domain = 'finance' AND action_type LIKE 'allowance%'`)).toEqual([{ action_type: 'allowance-settled' }]);
    });

    it('pays a fixed reward in another unit alongside, each with its own ledger row', async () => {
        await database.sql.query(choresSql([{ id: STARS_JOB, title: 'Stars job', startDate: '2026-11-03', people: [ELI], upForGrabs: true, reward: { amount: 3, currency: 'stars' } }]));
        await elisWeek();
        await done(STARS_JOB, ELI, '2026-11-03');

        await settle([{ expected: { GBP: 6.38, STARS: 3 } }]);
        expect(await holds(ELI)).toEqual({ GBP: 6.38, STARS: 3 });
        expect((await ledgerOf(ELI)).map((entry) => [entry.currency, entry.amount, entry.key])).toEqual([
            ['GBP', 6.38, `allowance:${ELI}:2026-11-02:2026-11-08:GBP`],
            ['STARS', 3, `allowance:${ELI}:2026-11-02:2026-11-08:STARS`],
        ]);
    });

    it('settles several periods together or none of them', async () => {
        await elisWeek();
        for (const day of ['2026-11-09', '2026-11-10']) await done(CAT, ELI, day);
        const at = new Date('2026-11-16T12:00:00Z');
        const both = (second: Record<string, number>) =>
            ask(PARENT, {
                operation: 'allowance-settle',
                memberId: ELI,
                requestId: id(830),
                periods: [
                    { ...WEEK, basis: -1, expected: { GBP: 6.38 }, outcome: 'paid' },
                    { periodStart: '2026-11-09', periodEnd: '2026-11-15', basis: -1, expected: second, outcome: 'paid' },
                ],
            }, at);

        await refused(() => both({ GBP: 9 }), 409, /period ending 2026-11-15 has changed/);
        expect(await both({ GBP: 1.25 })).toMatchObject({ settled: [{ revision: 0 }, { revision: 0 }], amountsByCurrency: { GBP: 7.63 } });
        expect((await ledgerOf(ELI)).map((entry) => entry.description)).toEqual(['Allowance distribution for period ending 2026-11-08', 'Allowance distribution for period ending 2026-11-15']);
    });
});

describe('a fixed reward', () => {
    it('goes to the first claim, and moves to it from a later one only by taking it back first', async () => {
        await elisWeek();
        await settle([{ expected: { GBP: 6.38 } }]);
        // Fay's claim, made offline earlier in the day, reaches the server after Eli was paid.
        await done(SWEEP, FAY, '2026-11-04', '2026-11-04T09:00:00.000Z');

        // Fay's own period: her claim wins, but the reward is held while it is still Eli's.
        await settle([{ expected: {} }], id(840), FAY);
        expect(await rows(`SELECT family_member_id FROM allowance_reward_payments`)).toEqual([{ family_member_id: ELI }]);

        // Eli's correction takes the £2 back, and gives the reward up.
        await settle([{ basis: 0, expected: { GBP: -2 }, confirmDebit: true }]);
        expect(await holds(ELI)).toEqual({ GBP: 4.38 });
        expect(await rows(`SELECT count(*)::integer AS n FROM allowance_reward_payments`)).toEqual([{ n: 0 }]);

        // Now Fay's period owes it to her.
        await settle([{ basis: 0, expected: { GBP: 2 } }], id(841), FAY);
        expect(await holds(FAY)).toEqual({ GBP: 2 });
        expect(await rows(`SELECT family_member_id, amount FROM allowance_reward_payments`)).toEqual([{ family_member_id: FAY, amount: 2 }]);
    });

    it('can be recorded as paid by a deposit made by hand, which no settlement then pays again', async () => {
        const sweep = await elisWeek();
        const envelope = (await ask(PARENT, { operation: 'create-initial', familyMemberId: ELI })) as string;
        await ask(PARENT, { operation: 'deposit', envelopeId: envelope, amount: 2, currency: 'GBP', description: 'Sweeping' });
        const deposit = (await rows(`SELECT id FROM allowance_transactions WHERE transaction_type = 'deposit'`))[0].id;

        const link = (completionId: string, transactionId: string) => ask(PARENT, { operation: 'allowance-reward-link', completionId, transactionId });
        await refused(() => link(id(100), deposit), 409, 'That job has no fixed reward.');
        await link(sweep, deposit);
        expect(await rows(`SELECT family_member_id, completion_id, transaction_id, settlement_id FROM allowance_reward_payments`)).toEqual([
            { family_member_id: ELI, completion_id: sweep, transaction_id: deposit, settlement_id: null },
        ]);
        await refused(() => link(sweep, deposit), 409, /paid already/);

        await settle([{ expected: { GBP: 4.38 } }]);
        expect(await holds(ELI)).toEqual({ GBP: 6.38 });
    });

    it('is linked only to a deposit by hand, in the reward\'s unit, into the claimant\'s own envelope', async () => {
        const sweep = await elisWeek();
        const elis = (await ask(PARENT, { operation: 'create-initial', familyMemberId: ELI })) as string;
        const fays = (await ask(PARENT, { operation: 'create-initial', familyMemberId: FAY })) as string;
        await ask(PARENT, { operation: 'deposit', envelopeId: fays, amount: 2, currency: 'GBP' });
        await ask(PARENT, { operation: 'deposit', envelopeId: elis, amount: 2, currency: 'USD' });
        const [fayDeposit, dollars] = (await rows(`SELECT id FROM allowance_transactions WHERE transaction_type = 'deposit' ORDER BY envelope_id = $1`, [elis])).map((row) => row.id);
        const link = (transactionId: string, principal: Principal = PARENT) => ask(principal, { operation: 'allowance-reward-link', completionId: sweep, transactionId });

        await refused(() => link(fayDeposit!), 409, /not in one of Eli's envelopes/);
        await refused(() => link(dollars!), 409, 'The reward is in GBP, and that deposit is not.');
        await refused(() => link(dollars!, ELI_HIMSELF), 403);
    });
});

describe('a period paid before settlements were kept', () => {
    it('is put right against what its ledger row paid, and its old payment goes on record first', async () => {
        await elisWeek();
        const envelope = (await ask(PARENT, { operation: 'create-initial', familyMemberId: ELI })) as string;
        const oldKey = `allowance:${ELI}:2026-11-02:2026-11-08:GBP`;
        await database.sql.query(
            `INSERT INTO allowance_transactions (id, envelope_id, transaction_type, amount, currency, description, created_by, distribution_key, created_at)
             VALUES ($1, $2, 'allowance-distribution', 6.38, 'GBP', 'Allowance distribution for period ending 2026-11-08', $3, $4, '2026-11-09T18:00:00Z')`,
            [createAllowanceDistributionTransactionId(ELI, '2026-11-02', '2026-11-08', 'GBP'), envelope, DANA, oldKey]
        );
        await database.sql.query(`INSERT INTO envelope_balances (envelope_id, currency, amount) VALUES ($1, 'GBP', 6.38)`, [envelope]);
        await database.sql.query(`UPDATE chore_completions SET allowance_awarded = true`);

        await done(CAT, ELI, '2026-11-05');
        await settle([{ expected: { GBP: 0.62 } }]);

        expect(await rows(`SELECT revision, outcome, paid FROM allowance_settlements ORDER BY revision`)).toEqual([
            { revision: 0, outcome: 'legacy', paid: { GBP: 6.38 } },
            { revision: 1, outcome: 'paid', paid: { GBP: 0.62 } },
        ]);
        expect(await holds(ELI)).toEqual({ GBP: 7 });
        expect((await ledgerOf(ELI)).map((entry) => entry.description)).toEqual(['Allowance distribution for period ending 2026-11-08', 'Allowance correction for period ending 2026-11-08']);
    });
});

describe('who may settle, and what', () => {
    it("is a parent's to do, for someone who exists, for the member's own periods once they are due", async () => {
        await elisWeek();
        await refused(() => settle([{ expected: { GBP: 6.38 } }], id(850), ELI, ELI_HIMSELF), 403);
        await refused(() => settle([{ expected: {} }], id(851), id(999)), 404);
        await refused(() => settle([]), 400, 'At least one allowance period');
        await refused(() => settle([{ expected: { GBP: 6.38 } }, { expected: { GBP: 6.38 } }]), 400, 'each period once');
        await refused(() => settle([{ periodEnd: 'whenever', expected: {} }]), 400, 'not a day');
        await refused(() => settle([{ expected: { GBP: Number.POSITIVE_INFINITY } }]), 400);
        await refused(() => settle([{ periodStart: '2026-11-03', periodEnd: '2026-11-09', expected: {} }]), 409, /no period Nov 3 – Nov 9/, 'stale');
        await refused(() => settle([{ periodStart: '2026-11-09', periodEnd: '2026-11-15', expected: {} }]), 409, undefined, 'not_due');

        // Once a period is settled, a correction names its days, and no other period may share them.
        await settle([{ expected: { GBP: 6.38 } }]);
        await done(CAT, ELI, '2026-11-05');
        await refused(() => settle([{ periodEnd: '2026-11-07', basis: 0, expected: { GBP: 0.62 } }]), 409, /was settled as Nov 2 – Nov 8/, 'stale');
        await database.sql.query(`UPDATE allowance_terms SET rrule = 'FREQ=WEEKLY;BYDAY=WE', start_date = '2026-11-04' WHERE family_member_id = $1`, [ELI]);
        await refused(
            () => ask(PARENT, { operation: 'allowance-settle', memberId: ELI, requestId: id(852), periods: [{ periodStart: '2026-11-04', periodEnd: '2026-11-10', basis: -1, expected: {}, outcome: 'paid' }] }, new Date('2026-11-12T12:00:00Z')),
            409,
            /overlaps Nov 2 – Nov 8, which was settled already/,
            'stale'
        );
    });

    it('passes the reason for a refusal on to the page', async () => {
        await elisWeek();
        await settle([{ expected: { GBP: 6.38 } }]);
        const parent = await createSession(database.db, PARENT);
        const response = await POST(
            deviceRequest('/api/finance/mutations', {
                sessionToken: parent.token,
                body: { operation: 'allowance-settle', memberId: ELI, requestId: id(860), periods: [{ ...WEEK, basis: -1, expected: { GBP: 6.38 }, outcome: 'paid' }] },
            })
        );
        expect(response.status).toBe(409);
        expect(await response.json()).toEqual({ error: 'The period ending 2026-11-08 has been settled since. Refresh to see where it stands now.', code: 'stale' });
    });
});

it('switches to a shared payday once, keeps personal bases and pays only the difference after backdating', async () => {
    const schedule = { startDate: WEEK.periodStart, rrule: 'FREQ=WEEKLY;BYDAY=MO', delayDays: 1 };
    const payday = { operation: 'allowance-payday', requestId: id(601), basis: 0, schedule, inherit: [ELI, FAY] } as const;
    await refused(() => ask(ELI_HIMSELF, {...payday, inherit:[ELI]}), 403);
    expect(await ask(PARENT, {...payday, inherit:[ELI,FAY]})).toMatchObject({version:1});
    expect(await ask(PARENT, {...payday, inherit:[ELI,FAY]})).toMatchObject({repeated:true});
    await refused(() => ask(PARENT,{...payday,requestId:id(602),inherit:[]}),409,undefined,'stale');
    expect(await rows('SELECT amount, unit, rrule FROM allowance_terms WHERE version=2')).toEqual(Array(2).fill({amount:5, unit:'GBP', rrule:null}));
    const terms = {operation:'allowance-terms', memberId:ELI, requestId:id(603), basis:2, effectiveFrom:WEEK.periodStart, amount:null, unit:null, schedule:null} as const;
    await refused(()=>ask(ELI_HIMSELF,terms),403);
    await ask(PARENT,terms);
    await rows("UPDATE chore_versions SET reward_amount=20, reward_currency='NPR' WHERE chore_id=$1",[SWEEP]);
    await elisWeek();
    await done(CAT,ELI,'2026-11-05');
    expect((await settle([{expected:{NPR:20}}])).amountsByCurrency).toEqual({NPR:20});
    const base = {...terms,basis:3,requestId:id(604),amount:35,unit:'NPR'};
    await ask(PARENT,base);
    expect(await ask(PARENT,base)).toMatchObject({repeated:true});
    await refused(()=>ask(PARENT,{...base,requestId:id(605)}),409,undefined,'stale');
    expect((await settle([{basis:0,expected:{NPR:35}}])).amountsByCurrency).toEqual({NPR:35});
    expect(await rows("SELECT amount FROM envelope_balances WHERE currency='NPR'")).toEqual([{amount:55}]);
    expect(await rows('SELECT amount FROM allowance_reward_payments')).toEqual([{amount:20}]);
});

it('reviews only the change in weight after time off is added to a paid period and again after cancellation',async()=>{
    await elisWeek();
    await settle([{expected:{GBP:6.38}}]);
    await rows("INSERT INTO time_off (id,family_member_id,first_day,return_day,every_chore) VALUES (gen_random_uuid(),$1,'2026-11-05','2026-11-06',true)",[ELI]);
    await settle([{basis:0,expected:{GBP:0.62}}]);
    expect(await holds(ELI)).toEqual({GBP:7});
    await rows("DELETE FROM time_off");
    await refused(()=>settle([{basis:1,expected:{GBP:-0.62}}]),409,undefined,'confirm_debit');
    await settle([{basis:1,expected:{GBP:-0.62},confirmDebit:true}]);
    expect(await holds(ELI)).toEqual({GBP:6.38});
});

it('does not charge for a day a chore was called off, and puts a paid week right when it is called off afterward', async () => {
    await elisWeek();
    // Seven days of the cat and one of the towels, of £5, and the £2 reward. Thursday's cat was not done.
    await settle([{ expected: { GBP: 6.38 } }]);
    await rows("INSERT INTO chore_skips (chore_id, day, entered_on, skipped_by) VALUES ($1, '2026-11-05', '2026-11-10', $2)", [CAT, DANA]);
    expect((await settle([{ basis: 0, expected: { GBP: 0.62 } }])).amountsByCurrency).toEqual({ GBP: 0.62 });
    expect(await holds(ELI)).toEqual({ GBP: 7 });
    // Put back, it is owed again, and nothing is taken without a parent's word.
    await rows('DELETE FROM chore_skips');
    await refused(() => settle([{ basis: 1, expected: { GBP: -0.62 } }]), 409, undefined, 'confirm_debit');
});

it('does not charge for a day called off before the week is paid', async () => {
    await elisWeek();
    await rows("INSERT INTO chore_skips (chore_id, day, entered_on) VALUES ($1, '2026-11-05', '2026-11-05')", [CAT]);
    await settle([{ expected: { GBP: 7 } }]);
    expect(await holds(ELI)).toEqual({ GBP: 7 });
});

it('pays the same for a week on its own and one of a time off that repeats', async () => {
    await elisWeek();
    // Every other week from three before, whose Thursday off is November 5.
    await rows("INSERT INTO time_off (id,family_member_id,first_day,return_day,every_chore,repeat_weeks) VALUES (gen_random_uuid(),$1,'2026-10-22','2026-10-23',true,2)",[ELI]);
    await settle([{expected:{GBP:7}}]);
    expect(await holds(ELI)).toEqual({GBP:7});
});

describe('a chore changed from a day', () => {
    /** Puts a version on a chore, as an edit saved from a day does. */
    const change = (choreId: string, from: string, set: Record<string, string>) =>
        rows(`INSERT INTO chore_versions (chore_id, effective_from, ${Object.keys(set).join(', ')}, changed_by) VALUES ($1, $2, ${Object.values(set).join(', ')}, $3)`, [choreId, from, DANA]);
    const paidFor = async () => (await rows(`SELECT assigned_weights, total_weight FROM allowance_settlements ORDER BY revision`)).map((row) => [row.assigned_weights, row.total_weight]);

    it('after a paid week leaves it settled', async () => {
        await elisWeek();
        await settle([{ expected: { GBP: 6.38 } }]);
        expect(await paidFor()).toEqual([[{ [CAT]: 7, [TOWELS]: 1 }, 8]]);
        await change(CAT, '2026-11-09', { weight: '4', reward_type: `'weight'` });
        await refused(() => settle([{ basis: 0, expected: {} }]), 409, /Nothing is owed/, 'stale');
    });

    it('within a paid week is put right once, by the days it covers', async () => {
        await elisWeek();
        await settle([{ expected: { GBP: 6.38 } }]);
        // Worth 3 from Saturday: 5 + 3 + 3 + 1 to do, all but Thursday's done, so 11 of 12 of £5, and the £2 reward.
        await change(CAT, '2026-11-07', { weight: '3', reward_type: `'weight'` });
        await refused(() => settle([{ basis: 0, expected: { GBP: 0 } }]), 409, undefined, 'stale');
        expect((await settle([{ basis: 0, expected: { GBP: 0.2 } }])).amountsByCurrency).toEqual({ GBP: 0.2 });
        expect(await holds(ELI)).toEqual({ GBP: 6.58 });
        expect(await paidFor()).toEqual([[{ [CAT]: 7, [TOWELS]: 1 }, 8], [{ [CAT]: 11, [TOWELS]: 1 }, 12]]);
        await refused(() => settle([{ basis: 1, expected: {} }]), 409, /Nothing is owed/, 'stale');
    });

    it('to someone else takes its days out of one child\'s week and leaves what they did in it', async () => {
        await elisWeek();
        await settle([{ expected: { GBP: 6.38 } }]);
        // Fay has the cat from Thursday. Eli still did it from Friday to Sunday, and work done counts for whoever did
        // it: 7 done of the 4 that were his, so £8.75 of the £5, and the £2 reward.
        await change(CAT, '2026-11-05', { assignee_ids: `ARRAY['${FAY}']::uuid[]` });
        expect((await settle([{ basis: 0, expected: { GBP: 4.37 } }])).amountsByCurrency).toEqual({ GBP: 4.37 });
        expect((await paidFor())[1]).toEqual([{ [CAT]: 3, [TOWELS]: 1 }, 4]);
    });

    it('that is stopped partway through asks nothing for the days after', async () => {
        for (const day of ['2026-11-02', '2026-11-03']) await done(CAT, ELI, day);
        await done(TOWELS, ELI, '2026-11-02');
        await change(CAT, '2026-11-05', { is_ended: 'true' });
        // Three of the four there were: two cats of three, and the towels.
        expect((await settle([{ expected: { GBP: 3.75 } }])).amountsByCurrency).toEqual({ GBP: 3.75 });
        expect(await paidFor()).toEqual([[{ [CAT]: 3, [TOWELS]: 1 }, 4]]);
    });

    it('that is removed keeps what was paid for it', async () => {
        await elisWeek();
        await settle([{ expected: { GBP: 6.38 } }]);
        await rows(`DELETE FROM chores WHERE id = $1`, [CAT]);
        await refused(() => settle([{ basis: 0, expected: {} }]), 409, /Nothing is owed/, 'stale');
        expect(await holds(ELI)).toEqual({ GBP: 6.38 });
    });
});

describe('an allowance that changes partway through a period', () => {
    // Lucy's April, from the Brennans' walkthrough: £12 a month, £14 from the 10th, and 208 of 246 weight done.
    const APRIL = { periodStart: '2027-04-01', periodEnd: '2027-04-30' };
    const MAY = new Date('2027-05-02T12:00:00.000Z');
    const monthly = { rrule: 'FREQ=MONTHLY;BYMONTHDAY=1', startDate: '2027-04-01', delayDays: 0 };
    let basis: number;
    const change = async (effectiveFrom: string, amount: number | null, unit: string | null = amount === null ? null : 'GBP') => {
        await ask(PARENT, { operation: 'allowance-terms', memberId: ELI, requestId: id(700 + basis), basis, effectiveFrom, amount, unit, schedule: monthly }, MAY);
        basis += 1;
    };
    const pay = (expected: Record<string, number>, more: Partial<AllowanceSettlementPeriod> = {}, requestId = id(900 + completionNumber++)) =>
        ask<AllowanceSettlementResult>(PARENT, { operation: 'allowance-settle', memberId: ELI, requestId, periods: [{ ...APRIL, basis: -1, expected, outcome: 'paid', ...more }] as AllowanceSettlementPeriod[] }, MAY);
    beforeEach(async () => {
        basis = 1;
        await rows(`UPDATE chore_versions SET effective_from = '2027-04-05', start_date = '2027-04-05', rrule = NULL, weight = 208 WHERE chore_id = $1`, [CAT]);
        await rows(`UPDATE chore_versions SET effective_from = '2027-04-06', start_date = '2027-04-06', rrule = NULL, weight = 38 WHERE chore_id = $1`, [TOWELS]);
        await done(CAT, ELI, '2027-04-05');
        await change('2027-04-01', 12);
    });
    const parts = async () => (await rows(`SELECT base_parts FROM allowance_settlements ORDER BY revision`)).map((row) => row.base_parts.map((part: any) => [part.firstDay, part.lastDay, part.amount, part.unit]));

    it("pays Lucy £11.33 of her £13.40, and records what the £13.40 was made of", async () => {
        await change('2027-04-10', 14);
        await refused(() => pay({ GBP: 11.84 }), 409, undefined, 'stale');
        expect((await pay({ GBP: 11.33 })).amountsByCurrency).toEqual({ GBP: 11.33 });
        expect(await parts()).toEqual([[['2027-04-01', '2027-04-09', 12, 'GBP'], ['2027-04-10', '2027-04-30', 14, 'GBP']]]);
        expect(await holds(ELI)).toEqual({ GBP: 11.33 });
    });

    it('pays a change from the first day of a period for all of it', async () => {
        await change('2027-04-01', 14);
        expect((await pay({ GBP: 11.84 })).amountsByCurrency).toEqual({ GBP: 11.84 });
        expect(await parts()).toEqual([[['2027-04-01', '2027-04-30', 14, 'GBP']]]);
    });

    it('puts a paid period right once, however often it is asked', async () => {
        await pay({ GBP: 10.15 });
        await change('2027-04-10', 14);
        const correction = { basis: 0 } as const;
        expect((await pay({ GBP: 1.18 }, correction, id(960))).amountsByCurrency).toEqual({ GBP: 1.18 });
        expect(await pay({ GBP: 1.18 }, correction, id(960))).toMatchObject({ repeated: true });
        await refused(() => pay({ GBP: 1.18 }, correction, id(961)), 409, undefined, 'stale');
        await refused(() => pay({}, { basis: 1 }, id(962)), 409, /Nothing is owed/, 'stale');
        expect(await holds(ELI)).toEqual({ GBP: 11.33 });
        expect((await parts()).map((settlement) => settlement.length)).toEqual([1, 2]);
    });

    it('pays each unit when the unit changes, with a parent\'s own amount in the new one', async () => {
        await change('2027-04-16', 20, 'EUR');
        // Half a month of each: £6 and €10, and 208 of 246 of both.
        expect((await pay({ GBP: 5.07, EUR: 8.46 }, { amount: 9 })).amountsByCurrency).toEqual({ GBP: 5.07, EUR: 9 });
        expect(await holds(ELI)).toEqual({ EUR: 9, GBP: 5.07 });
        expect((await ledgerOf(ELI)).map((row) => [row.currency, row.amount]).sort()).toEqual([['EUR', 9], ['GBP', 5.07]]);
    });

    it('takes a base away, or brings one in, from the day it says', async () => {
        await change('2027-04-10', null);
        expect((await pay({ GBP: 3.04 })).amountsByCurrency).toEqual({ GBP: 3.04 });
        await change('2027-04-01', null);
        await change('2027-04-10', 14);
        // Rewards only for nine days, then £14: £9.80, against the £3.60 it was paid from.
        expect((await pay({ GBP: 5.25 }, { basis: 0 })).amountsByCurrency).toEqual({ GBP: 5.25 });
    });
});
