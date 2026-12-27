import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ensureFirstEnvelope, findExchangeRate, requestFinance, setDefaultEnvelope, updateEnvelope, type Envelope, type LedgerEntry, type Principal } from '@family-organizer/data';
import { readArrived } from '@family-organizer/data/finance/awaited';
import { balancesAfter, readCurrencyUses, readEnvelopes, readLedger, readWithdrawals, toEntry, toEnvelopes } from '@family-organizer/data/finance/reads';
import { OfflineError, ServerRefusedError } from '@family-organizer/data/powersync/server';
import type { TestDevice } from '@/test/utils/device';
import { household, realServer, type Household } from '@/test/utils/data-area';
import { DANA, ELI, FAY, seedFamily } from '@/test/utils/family-fixture';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';

// Money on a device: read from its own database, changed by asking the real finance route, and seen again when
// what the server wrote has been delivered.

const parent: Principal = { type: 'parent', familyMemberId: DANA };
const eli: Principal = { type: 'kid', familyMemberId: ELI };

let server: TestDatabase;
let home: Household;
beforeEach(async () => {
    server = await createTestDatabase();
    await seedFamily(server);
    home = household(() => server);
});
afterEach(async () => {
    await home.close();
    await server.close();
});

const onServer = async <Row = Record<string, any>>(text: string, params: unknown[] = []) => (await server.sql.query<Row>(text, params as any[])).rows;
const envelopesOn = async (device: TestDevice, memberId?: string): Promise<Envelope[]> => toEnvelopes(await readEnvelopes(device.device.db, memberId));

describe('what the ledger says of the family\'s currencies', () => {
    it('counts the entries that moved something, and not the row an envelope opens with', async () => {
        const device = await home.deviceFor(parent, { online: true });
        const savings = await ensureFirstEnvelope(ELI);
        const spending = await requestFinance<string>({ operation: 'create-envelope', familyMemberId: ELI, name: 'Spending', isDefault: false });
        await home.sync(device);
        expect(await readCurrencyUses(device.device.db)).toEqual([]);

        await requestFinance({ operation: 'deposit', envelopeId: savings, amount: 5, currency: 'GBP' });
        await requestFinance({ operation: 'deposit', envelopeId: savings, amount: 9, currency: 'EUR' });
        await requestFinance({ operation: 'transfer', sourceEnvelopeId: savings, destinationEnvelopeId: spending, amount: 2, currency: 'GBP' });
        await home.sync(device);
        const uses = await readCurrencyUses(device.device.db);
        expect(uses.map((use) => [use.currency, use.entries])).toEqual([['EUR', 1], ['GBP', 3]]);
        expect(uses.every((use) => use.latest.startsWith('20'))).toBe(true);
    });
});

describe('money that has been moved and has not arrived', () => {
    it('is known by the ledger row the server answered with, which comes in the same delivery as the balance', async () => {
        const device = await home.deviceFor(parent, { online: true });
        const savings = await ensureFirstEnvelope(ELI);
        await home.sync(device);

        const row = await requestFinance<string>({ operation: 'deposit', envelopeId: savings, amount: 5, currency: 'GBP' });
        expect(await readArrived(device.device.db, [row])).toEqual([]);
        expect((await envelopesOn(device, ELI))[0]!.balances).toEqual({});
        await home.sync(device);
        expect(await readArrived(device.device.db, [row, 'another'])).toEqual([row]);
        expect((await envelopesOn(device, ELI))[0]!.balances).toEqual({ GBP: 5 });
        expect(await readArrived(device.device.db, [])).toEqual([]);
    });
});

describe('a member\'s envelopes', () => {
    it('are made by the server and arrive on the device with what they hold and which is the default', async () => {
        const device = await home.deviceFor(parent, { online: true });
        const savings = await ensureFirstEnvelope(ELI);
        const spending = await requestFinance<string>({ operation: 'create-envelope', familyMemberId: ELI, name: 'Spending', isDefault: false, goalAmount: 20, goalCurrency: 'USD' });
        await requestFinance({ operation: 'deposit', envelopeId: savings, amount: 12.5, currency: 'USD' });
        await requestFinance({ operation: 'deposit', envelopeId: savings, amount: 3, currency: 'STARS' });
        await requestFinance({ operation: 'transfer', sourceEnvelopeId: savings, destinationEnvelopeId: spending, amount: 2.5, currency: 'USD' });

        // Nothing is on the device until it is delivered: the device wrote none of it.
        expect(await envelopesOn(device, ELI)).toEqual([]);
        await home.sync(device);

        expect(await envelopesOn(device, ELI)).toEqual([
            { id: savings, familyMemberId: ELI, name: 'Savings', description: null, goalAmount: null, goalCurrency: null, balances: { STARS: 3, USD: 10 }, isDefault: true },
            { id: spending, familyMemberId: ELI, name: 'Spending', description: null, goalAmount: 20, goalCurrency: 'USD', balances: { USD: 2.5 }, isDefault: false },
        ]);
        expect(await envelopesOn(device, FAY)).toEqual([]);
        expect((await envelopesOn(device)).map((envelope) => envelope.name)).toEqual(['Savings', 'Spending']);
        const ledger = await readLedger(device.device.db, { envelopeIds: [spending] });
        expect(ledger.map((entry) => [entry.transaction_type, entry.amount, entry.source_envelope_id, entry.created_by])).toEqual([['transfer-in', 2.5, savings, DANA], ['init', 0, null, DANA]]);
        expect((await readLedger(device.device.db, { limit: 2 })).length).toBe(2);
        expect(await readLedger(device.device.db, { envelopeIds: [] })).toEqual([]);
    });

    it('are renamed and given a goal on the device, by their owner or a parent, with an entry in the history', async () => {
        const parents = await home.deviceFor(parent, { online: true });
        const savings = await ensureFirstEnvelope(ELI);
        const fays = await ensureFirstEnvelope(FAY);
        await home.sync(parents);

        const kids = await home.deviceFor(eli);
        await updateEnvelope(savings, { name: '  Bike fund ', description: 'A red one', goalAmount: 120, goalCurrency: 'usd' });
        await updateEnvelope(savings, { name: 'Bike fund' });
        await expect(updateEnvelope(fays, { name: 'Mine now' })).rejects.toMatchObject({ reason: 'not_yours' });
        await expect(updateEnvelope(savings, { name: ' ' })).rejects.toThrow('cannot be empty');
        await expect(updateEnvelope(savings, { goalAmount: -1 })).rejects.toThrow('must be positive');

        expect(await home.sync(kids)).toEqual([{ ok: true }]);
        expect(await onServer(`SELECT name, description, goal_amount, goal_currency FROM allowance_envelopes WHERE id = $1`, [savings])).toEqual([{ name: 'Bike fund', description: 'A red one', goal_amount: 120, goal_currency: 'USD' }]);
        expect(await onServer(`SELECT action_type, summary, actor_id FROM history_events WHERE action_type = 'envelope_updated'`)).toEqual([{ action_type: 'envelope_updated', summary: "Updated Eli's Bike fund", actor_id: ELI }]);

        // Removing the goal removes its currency with it.
        await updateEnvelope(savings, { goalAmount: null });
        await home.sync(kids);
        expect(await onServer(`SELECT goal_amount, goal_currency FROM allowance_envelopes WHERE id = $1`, [savings])).toEqual([{ goal_amount: null, goal_currency: null }]);
    });

    it('have their default chosen on the device, with no connection, among the member\'s own that are in use', async () => {
        const parents = await home.deviceFor(parent, { online: true });
        const savings = await ensureFirstEnvelope(ELI);
        const spending = await requestFinance<string>({ operation: 'create-envelope', familyMemberId: ELI, name: 'Spending', isDefault: false });
        const old = await requestFinance<string>({ operation: 'create-envelope', familyMemberId: ELI, name: 'Old', isDefault: false });
        const fays = await ensureFirstEnvelope(FAY);
        const faysOther = await requestFinance<string>({ operation: 'create-envelope', familyMemberId: FAY, name: 'Other', isDefault: false });
        await home.sync(parents);

        const kids = await home.deviceFor(eli);
        await setDefaultEnvelope(ELI, spending);
        expect((await envelopesOn(kids, ELI)).filter((envelope) => envelope.isDefault).map((envelope) => envelope.name)).toEqual(['Spending']);
        await expect(setDefaultEnvelope(ELI, fays)).rejects.toThrow('one of the member\'s own');
        await expect(setDefaultEnvelope(FAY, faysOther)).rejects.toMatchObject({ reason: 'not_yours' });
        expect(await home.sync(kids)).toEqual([{ ok: true }]);
        expect(await onServer(`SELECT default_envelope_id FROM family_members WHERE id = $1`, [ELI])).toEqual([{ default_envelope_id: spending }]);

        // Archived on the server while this device had not heard: the choice is refused there, and put right here.
        await setDefaultEnvelope(ELI, old);
        home.use(parents);
        await requestFinance({ operation: 'archive', envelopeId: old, transferToEnvelopeId: savings });
        expect(await home.sync(kids)).toMatchObject([{ ok: false, reason: 'conflict' }]);
        expect((await envelopesOn(kids, ELI)).map((envelope) => [envelope.name, envelope.isDefault])).toEqual([['Savings', false], ['Spending', true]]);
    });
});

describe('what was held after each line of the ledger', () => {
    const entry = (id: string, envelopeId: string, type: string, amount: number, more: Partial<LedgerEntry> = {}): LedgerEntry => ({ id, envelopeId, type, amount, currency: 'USD', description: '', sourceEnvelopeId: null, destinationEnvelopeId: null, createdBy: null, createdAt: '2027-03-01T00:00:00.000Z', ...more });
    const across = { sourceEnvelopeId: 'spend', destinationEnvelopeId: 'save' };
    // Newest first.
    const ledger = [
        entry('e', 'save', 'deposit', 7, { currency: 'npr' }),
        entry('d', 'spend', 'withdrawal', -3),
        entry('c', 'save', 'transfer-in', 4, across),
        entry('b', 'spend', 'transfer-out', -4, across),
        entry('a', 'spend', 'deposit', 10),
    ];
    const after = (envelopes: string[], balances: Record<string, number>) => Object.fromEntries(balancesAfter(ledger, new Set(envelopes), balances));

    it('counts back from what there is now, in each currency, for one envelope', () => {
        expect(after(['spend'], { USD: 3 })).toEqual({ d: 3, b: 6, a: 10 });
        expect(after(['save'], { USD: 4, NPR: 7 })).toEqual({ e: 7, c: 4 });
    });

    it('is of all of them together otherwise, which a transfer between two of them does not change', () => {
        expect(after(['spend', 'save'], { USD: 7, NPR: 7 })).toEqual({ e: 7, d: 7, c: 10, b: 10, a: 10 });
    });

    it('is what the device was sent, from the server\'s own ledger', async () => {
        const device = await home.deviceFor(parent, { online: true });
        const savings = await ensureFirstEnvelope(ELI);
        for (const amount of [5, 7.25]) await requestFinance({ operation: 'deposit', envelopeId: savings, amount, currency: 'USD' });
        await requestFinance({ operation: 'withdraw', envelopeId: savings, amount: 2, currency: 'USD' });
        await home.sync(device);
        const rows = await readLedger(device.device.db, {});
        const [envelope] = await envelopesOn(device, ELI);
        const held = balancesAfter(rows.map(toEntry), new Set([savings]), envelope!.balances);
        expect(rows.map(({ id, transaction_type }) => [transaction_type, held.get(id)])).toEqual([['withdrawal', 10.25], ['deposit', 12.25], ['deposit', 5], ['init', 0]]);
    });
});

describe('a withdrawal that waits for a parent', () => {
    it('reaches every device, and so does what the parent said', async () => {
        const kid = await home.deviceFor(eli, { online: true });
        const savings = await ensureFirstEnvelope(ELI);
        const dana = await home.deviceFor(parent, { online: true });
        await requestFinance({ operation: 'deposit', envelopeId: savings, amount: 9, currency: 'USD' });
        await home.use(kid);
        const withdrawal = await requestFinance<string>({ operation: 'withdraw', envelopeId: savings, amount: 4, currency: 'USD', description: 'A kite' });
        await home.sync(dana);
        expect(await readWithdrawals(dana.device.db)).toMatchObject([{ id: withdrawal, family_member_id: ELI, envelope_name: 'Savings', amount: -4, description: 'A kite', outcome: null }]);

        await home.use(dana);
        await requestFinance({ operation: 'withdraw-decide', withdrawalId: withdrawal, outcome: 'declined', note: 'Not today' });
        await home.sync(kid);
        expect(await readWithdrawals(kid.device.db)).toMatchObject([{ id: withdrawal, outcome: 'declined', decided_by: DANA, note: 'Not today' }]);
        expect((await envelopesOn(kid, ELI))[0]!.balances).toEqual({ USD: 9 });
    });
});

describe('asking the server about money', () => {
    it('says so when there is no connection, and gives the server\'s reason when it will not', async () => {
        await home.deviceFor(parent);
        await expect(requestFinance({ operation: 'create-initial', familyMemberId: ELI })).rejects.toBeInstanceOf(OfflineError);

        const parents = await home.deviceFor(parent, { online: true });
        const savings = await ensureFirstEnvelope(ELI);
        const refused = await requestFinance({ operation: 'withdraw', envelopeId: savings, amount: 5, currency: 'USD' }).catch((error) => error);
        expect(refused).toBeInstanceOf(ServerRefusedError);
        expect(refused).toMatchObject({ status: 400, code: 'finance_refused', message: 'Insufficient USD funds in Savings. Available: 0, Tried: 5' });
        await home.sync(parents);

        await home.deviceFor(eli, { online: true });
        await expect(requestFinance({ operation: 'archive', envelopeId: savings, transferToEnvelopeId: savings })).rejects.toMatchObject({ status: 403, message: 'Parent access required.' });
    });
});

describe('an answer that never came', () => {
    /** A parent's device whose first answers are lost: the server does what it is asked, and the device never hears. */
    async function losing(answers: number, how: 'dropped' | 'cut off' | 'broken' = 'dropped') {
        const real = realServer(() => server, parent);
        const lost = { left: answers };
        const device = await home.deviceFor(parent, {
            server: async (path, init) => {
                const answer = await real(path, init);
                if (lost.left <= 0) return answer;
                lost.left -= 1;
                if (how === 'dropped') throw new Error('The network went away');
                return how === 'broken' ? { status: 502, body: { error: 'Bad gateway' } } : { status: 200, body: null };
            },
        });
        return { device, lost };
    }
    const holds = async (envelopeId: string) => (await onServer(`SELECT amount FROM envelope_balances WHERE envelope_id = $1`, [envelopeId]))[0]?.amount ?? 0;

    it.each(['dropped', 'cut off', 'broken'] as const)('is asked for again without the money moving twice: %s', async (how) => {
        const { lost } = await losing(0, how);
        const savings = await ensureFirstEnvelope(ELI);
        const deposit = { operation: 'deposit', envelopeId: savings, amount: 5, currency: 'USD' } as const;

        lost.left = 2;
        await expect(requestFinance({ ...deposit })).rejects.toThrow();
        await expect(requestFinance({ ...deposit })).rejects.toThrow();
        const row = await requestFinance<string>({ ...deposit });
        expect(await holds(savings)).toBe(5);
        expect(await onServer(`SELECT id FROM allowance_transactions WHERE transaction_type = 'deposit'`)).toEqual([{ id: row }]);

        // It has been answered. Asked for once more, it is a second deposit of the same amount.
        await requestFinance({ ...deposit });
        expect(await holds(savings)).toBe(10);
    });

    it('is not taken for the answer to a different change', async () => {
        const { lost } = await losing(0);
        const savings = await ensureFirstEnvelope(ELI);
        lost.left = 1;
        await expect(requestFinance({ operation: 'deposit', envelopeId: savings, amount: 5, currency: 'USD' })).rejects.toBeInstanceOf(OfflineError);
        await requestFinance({ operation: 'deposit', envelopeId: savings, amount: 6, currency: 'USD' });
        expect(await holds(savings)).toBe(11);
    });

    it('is counted once when it was asked for twice in one breath', async () => {
        await losing(0);
        const savings = await ensureFirstEnvelope(ELI);
        const deposit = { operation: 'deposit', envelopeId: savings, amount: 5, currency: 'USD' } as const;
        const [one, other] = await Promise.all([requestFinance(deposit), requestFinance(deposit)]);
        expect(one).toBe(other);
        expect(await holds(savings)).toBe(5);
    });
});

describe('an exchange rate', () => {
    const rates = [
        { baseCurrency: 'USD', targetCurrency: 'NPR', rate: 133, fetchedAt: '2026-03-09T10:00:00.000Z' },
        { baseCurrency: 'USD', targetCurrency: 'EUR', rate: 0.95, fetchedAt: '2026-03-09T12:00:00.000Z' },
    ];

    it('is found directly, turned round, or through the currency both are priced in', () => {
        expect(findExchangeRate(rates, 'usd', 'NPR')).toEqual({ rate: 133, fetchedAt: '2026-03-09T10:00:00.000Z' });
        expect(findExchangeRate(rates, 'NPR', 'USD')?.rate).toBeCloseTo(1 / 133);
        expect(findExchangeRate(rates, 'EUR', 'NPR')).toEqual({ rate: 133 / 0.95, fetchedAt: '2026-03-09T10:00:00.000Z' });
        expect(findExchangeRate(rates, 'NPR', 'NPR')?.rate).toBe(1);
        expect(findExchangeRate(rates, 'USD', 'STARS')).toBeNull();
        expect(findExchangeRate(rates, '', 'USD')).toBeNull();
    });
});
