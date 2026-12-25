import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DeviceOperation, Principal } from '@family-organizer/data';
import { POST } from '@/app/api/sync/upload/route';
import { createSession, drainSession, endSession, type Session } from '@/lib/server/sessions';
import { applyUpload, GenerationChangedError, pruneUploads, UPLOAD_RECORD_DAYS, WritesFrozenError, type UploadedTransaction } from '@/lib/server/upload';
import { DANA, deviceRequest, DISHES, ELI, FAY, LAUNDRY, seedFamily } from '@/test/utils/family-fixture';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';

// The upload route against a real Postgres: what a device sends is judged by the row as the database holds it,
// applied wholly or not at all, and applied once.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const DAY = '2026-03-09';
const NOON = '2026-03-09T12:00:00.000Z';
const ONE = '2026-03-09T13:00:00.000Z';

let database: TestDatabase;
let nextTransaction: number;
beforeEach(async () => {
    database = await createTestDatabase();
    await seedFamily(database);
    nextTransaction = 1;
});
afterEach(() => database.close());

const signedIn = async (principal: Principal) => (await createSession(database.db, principal)).session;
const asParent = () => signedIn({ type: 'parent', familyMemberId: DANA });
const asEli = () => signedIn({ type: 'kid', familyMemberId: ELI });
const asFay = () => signedIn({ type: 'kid', familyMemberId: FAY });

const transaction = (operations: DeviceOperation[], overrides: Partial<UploadedTransaction> = {}): UploadedTransaction => ({
    uploadId: `upload-${String(nextTransaction++).padStart(12, '0')}`, dataGeneration: 1, mutation: 'completeChore', operations, ...overrides,
});
const send = (session: Session, operations: DeviceOperation[], overrides: Partial<UploadedTransaction> = {}) => applyUpload(database.db, session, transaction(operations, overrides));

const rows = async <T = Record<string, any>>(text: string, params: unknown[] = []) => (await database.sql.query<T>(text, params as any[])).rows;
const completion = async (completionId: string) => (await rows(`SELECT completed_by, marked_by, completed_at, not_done, allowance_awarded FROM chore_completions WHERE id = $1`, [completionId]))[0] ?? null;

/** What completing a chore sends: the completion, the history entry, and whom the entry affected, as one transaction. */
const completing = (who: string, options: { completionId?: string; chore?: string; eventId?: string; at?: string; markedBy?: string | null; awarded?: number } = {}): DeviceOperation[] => {
    const eventId = options.eventId ?? id(600 + nextTransaction);
    return [
        { op: 'PUT', table: 'chore_completions', id: options.completionId ?? id(400 + nextTransaction), data: { chore_id: options.chore ?? DISHES, completed_by: who, marked_by: options.markedBy ?? null, date_due: DAY, completed_at: options.at ?? NOON, not_done: 0, allowance_awarded: options.awarded ?? 0 } },
        { op: 'PUT', table: 'history_events', id: eventId, data: { occurred_at: options.at ?? NOON, domain: 'chores', action_type: 'chore_marked_done', summary: 'Completed a chore', source: 'manual', actor_id: options.markedBy ?? who, chore_id: options.chore ?? DISHES, scheduled_for: DAY, metadata: JSON.stringify({ dateDue: DAY }) } },
        { op: 'PUT', table: 'history_event_members', id: `${eventId}.${who}`, data: { history_event_id: eventId, family_member_id: who } },
    ];
};

describe('a transaction a kid may make', () => {
    it('is applied whole, and recorded', async () => {
        const result = await send(await asEli(), completing(ELI, { completionId: id(40), eventId: id(60) }));

        expect(result).toEqual({ outcome: { ok: true }, replayed: false });
        expect(await completion(id(40))).toEqual({ completed_by: ELI, marked_by: null, completed_at: NOON, not_done: false, allowance_awarded: false });
        expect(await rows(`SELECT actor_id, chore_id, scheduled_for, metadata FROM history_events`)).toEqual([{ actor_id: ELI, chore_id: DISHES, scheduled_for: DAY, metadata: { dateDue: DAY } }]);
        expect(await rows(`SELECT family_member_id FROM history_event_members`)).toEqual([{ family_member_id: ELI }]);
        expect(await rows(`SELECT principal, mutation, outcome FROM sync_uploads`)).toEqual([{ principal: `kid-${ELI}`, mutation: 'completeChore', outcome: { ok: true } }]);
        expect(await rows(`SELECT 1 FROM write_refusals`)).toEqual([]);
    });

    it('can be unchecked by sending only what changed', async () => {
        const eli = await asEli();
        await send(eli, completing(ELI, { completionId: id(40) }));
        expect((await send(eli, [{ op: 'PATCH', table: 'chore_completions', id: id(40), data: { completed_at: null } }])).outcome).toEqual({ ok: true });
        expect((await completion(id(40)))?.completed_at).toBeNull();
    });
});

describe('a transaction with one write that is not allowed', () => {
    it('is refused whole: the writes that were allowed are not applied either', async () => {
        // A completion for Fay that does not say Eli made it, which he cannot write, with the history entry for it.
        const result = await send(await asEli(), completing(FAY, { completionId: id(40) }));

        expect(result).toEqual({ outcome: { ok: false, reason: 'not_yours', table: 'chore_completions', rowId: id(40) }, replayed: false });
        expect(await rows(`SELECT 1 FROM chore_completions`)).toEqual([]);
        expect(await rows(`SELECT 1 FROM history_events`)).toEqual([]);
    });

    it('is recorded, and the person who made it is told', async () => {
        await send(await asEli(), completing(ELI, { awarded: 1, completionId: id(40) }));

        expect(await rows(`SELECT family_member_id, principal_type, mutation, reason, table_name, row_id, dismissed_at FROM write_refusals`)).toEqual([
            { family_member_id: ELI, principal_type: 'kid', mutation: 'completeChore', reason: 'column_not_allowed', table_name: 'chore_completions', row_id: id(40), dismissed_at: null },
        ]);
        expect((await rows(`SELECT outcome FROM sync_uploads`))[0].outcome).toMatchObject({ ok: false, reason: 'column_not_allowed' });
    });
});

describe('what a device calls a write', () => {
    it('does not decide what it is: sending an existing row as new is judged as the change it would make', async () => {
        await send(await asEli(), completing(ELI, { completionId: id(40) }));

        // Fay sends Eli's completion again, as hers.
        const stolen = await send(await asFay(), completing(FAY, { completionId: id(40), at: ONE }));
        expect(stolen.outcome).toMatchObject({ ok: false, reason: 'already_claimed' });
        // Eli sends his own again, marked as paid.
        const paid = await send(await asEli(), completing(ELI, { completionId: id(40), awarded: 1 }));
        expect(paid.outcome).toMatchObject({ ok: false, reason: 'column_not_allowed' });

        expect(await completion(id(40))).toMatchObject({ completed_by: ELI, completed_at: NOON, allowance_awarded: false });
    });

    it('does not let a delete and a re-creation do what a change could not', async () => {
        await send(await asEli(), completing(ELI, { completionId: id(40) }));

        const result = await send(await asFay(), [{ op: 'DELETE', table: 'chore_completions', id: id(40) }, ...completing(FAY, { completionId: id(40) })]);

        expect(result.outcome).toMatchObject({ ok: false, reason: 'not_allowed' });
        expect(await completion(id(40))).toMatchObject({ completed_by: ELI });
    });

    it('is nothing at all when the row it changes has gone', async () => {
        const result = await send(await asEli(), [{ op: 'PATCH', table: 'chore_completions', id: id(49), data: { completed_at: NOON } }]);
        expect(result.outcome).toEqual({ ok: true });
        expect(await rows(`SELECT 1 FROM chore_completions`)).toEqual([]);
    });
});

describe('one person\'s chore on one day, recorded twice at once', () => {
    const DONE_BY_FAY = { completionId: id(42), markedBy: FAY, at: ONE };

    it('is one record, which keeps the first time and name, whatever ids it came with', async () => {
        expect((await send(await asEli(), completing(ELI, { completionId: id(41) }))).outcome).toEqual({ ok: true });
        expect((await send(await asFay(), completing(ELI, DONE_BY_FAY))).outcome).toEqual({ ok: true });

        expect(await rows(`SELECT id, marked_by, completed_at FROM chore_completions`)).toMatchObject([{ id: id(41), marked_by: null, completed_at: NOON }]);
        expect(await rows(`SELECT 1 FROM write_refusals`)).toEqual([]);
    });

    it('is still one when both arrive together', async () => {
        const [eli, fay] = [await asEli(), await asFay()];
        const outcomes = await Promise.all(Array.from({ length: 12 }, (_, n) => (n % 2 ? send(eli, completing(ELI, { completionId: id(800 + n), eventId: id(900 + n) })) : send(fay, completing(ELI, { ...DONE_BY_FAY, completionId: id(800 + n), eventId: id(900 + n) })))));
        expect(outcomes.map(({ outcome }) => outcome.ok)).toEqual(outcomes.map(() => true));
        expect(await rows(`SELECT 1 FROM chore_completions`)).toHaveLength(1);
    });

    it('is not one person\'s when another\'s name is put on it dishonestly', async () => {
        await rows(`INSERT INTO chore_completions (id, chore_id, completed_by, date_due) VALUES ('${id(41)}', '${DISHES}', '${ELI}', '${DAY}')`);
        expect((await send(await asFay(), completing(ELI, { completionId: id(42), markedBy: DANA }))).outcome).toMatchObject({ ok: false, reason: 'not_yours' });
        expect(await completion(id(41))).toMatchObject({ completed_at: null, marked_by: null });
    });
});

describe('two kids claiming one chore', () => {
    it('gives it to the first to arrive and tells the second', async () => {
        const claim = id(41); // The id both devices worked out for this chore and day.
        const first = await send(await asEli(), completing(ELI, { completionId: claim, chore: LAUNDRY }));
        const second = await send(await asFay(), completing(FAY, { completionId: claim, chore: LAUNDRY, at: ONE }));

        expect(first.outcome).toEqual({ ok: true });
        expect(second.outcome).toEqual({ ok: false, reason: 'already_claimed', table: 'chore_completions', rowId: claim });
        expect(await completion(claim)).toMatchObject({ completed_by: ELI, completed_at: NOON });
        expect(await rows(`SELECT family_member_id, reason FROM write_refusals`)).toEqual([{ family_member_id: FAY, reason: 'already_claimed' }]);
        // Fay's history entry went with her claim.
        expect(await rows(`SELECT actor_id FROM history_events`)).toEqual([{ actor_id: ELI }]);
    });

    it('lets the second take it once the first has unchecked it', async () => {
        const claim = id(41);
        const eli = await asEli();
        await send(eli, completing(ELI, { completionId: claim, chore: LAUNDRY }));
        await send(eli, [{ op: 'PATCH', table: 'chore_completions', id: claim, data: { completed_at: null } }]);

        const taken = await send(await asFay(), completing(FAY, { completionId: claim, chore: LAUNDRY, at: ONE, markedBy: FAY }));

        expect(taken.outcome).toEqual({ ok: true });
        expect(await completion(claim)).toMatchObject({ completed_by: FAY, marked_by: FAY, completed_at: ONE });
    });
});

describe('a transaction that is sent again', () => {
    it('is applied once: a retry after the answer was lost does not undo what another device did since', async () => {
        const eli = await asEli();
        await send(eli, completing(ELI, { completionId: id(40) }));
        // Eli unchecks it. The server applies that, and the answer never reaches his device.
        const uncheck = transaction([{ op: 'PATCH', table: 'chore_completions', id: id(40), data: { completed_at: null } }]);
        await applyUpload(database.db, eli, uncheck);
        // A parent puts it back, from another device.
        await send(await asParent(), [{ op: 'PATCH', table: 'chore_completions', id: id(40), data: { completed_at: ONE } }]);

        // Eli's device, having heard nothing, sends the same transaction again.
        const retry = await applyUpload(database.db, eli, uncheck);

        expect(retry).toEqual({ outcome: { ok: true }, replayed: true });
        expect((await completion(id(40)))?.completed_at).toBe(ONE);
    });

    it('gets the same refusal, and the person is not told twice', async () => {
        const eli = await asEli();
        const refusedOnce = transaction(completing(FAY, { completionId: id(40) }));
        const first = await applyUpload(database.db, eli, refusedOnce);
        const again = await applyUpload(database.db, eli, refusedOnce);

        expect(again).toEqual({ outcome: first.outcome, replayed: true });
        expect(await rows(`SELECT 1 FROM write_refusals`)).toHaveLength(1);
    });

    it('is known by the id its mutation gave it, so another transaction is never taken for it', async () => {
        const eli = await asEli();
        await send(eli, completing(ELI, { completionId: id(40) }), { uploadId: 'aaaaaaaa-0000-4000-8000-000000000001' });
        const other = await send(eli, completing(ELI, { completionId: id(41), chore: LAUNDRY }), { uploadId: 'aaaaaaaa-0000-4000-8000-000000000002' });
        expect(other).toEqual({ outcome: { ok: true }, replayed: false });
        expect(await rows(`SELECT upload_id FROM sync_uploads ORDER BY upload_id`)).toEqual([{ upload_id: 'aaaaaaaa-0000-4000-8000-000000000001' }, { upload_id: 'aaaaaaaa-0000-4000-8000-000000000002' }]);
    });
});

describe('the record of uploads', () => {
    it('is kept for ninety days, so a late retry is still answered and not applied again, and dropped after', async () => {
        const eli = await asEli();
        const first = transaction(completing(ELI, { completionId: id(40) }));
        await applyUpload(database.db, eli, first);
        const daysOn = (days: number) => new Date(Date.now() + days * 86_400_000);

        expect(await pruneUploads(database.db, daysOn(UPLOAD_RECORD_DAYS - 1))).toBe(0);
        expect(await applyUpload(database.db, eli, first)).toEqual({ outcome: { ok: true }, replayed: true });

        expect(await pruneUploads(database.db, daysOn(UPLOAD_RECORD_DAYS + 1))).toBe(1);
        expect(await rows(`SELECT 1 FROM sync_uploads`)).toEqual([]);
        // What it wrote is untouched: only the record of having written it goes.
        expect(await completion(id(40))).toMatchObject({ completed_by: ELI });
    });
});

describe('a write that is malformed', () => {
    it.each([
        ['a table no device may write', { op: 'PUT', table: 'auth_sessions', id: id(1), data: {} }],
        ['a column no device may send', { op: 'PATCH', table: 'family_members', id: ELI, data: { pin_hash: 'x' } }],
        ['a name that is really SQL', { op: 'PATCH', table: 'chores', id: DISHES, data: { 'title = (SELECT pin_hash FROM family_members LIMIT 1) --': 'x' } }],
        ['a value of the wrong kind', { op: 'PATCH', table: 'chore_versions', id: `${DISHES}.2026-01-01`, data: { start_date: 'tomorrow' } }],
    ] as Array<[string, DeviceOperation]>)('is refused as invalid, with nothing run: %s', async (_what, operation) => {
        const result = await send(await asParent(), [operation]);
        expect(result.outcome).toMatchObject({ ok: false, reason: 'invalid' });
        expect((await rows(`SELECT title, start_date FROM chores JOIN chore_versions ON chore_id = id WHERE id = $1`, [DISHES]))[0]).toEqual({ title: 'Dishes', start_date: '2026-01-01' });
    });

    it('is refused as invalid when the database will not hold it', async () => {
        // A completion needs a due day.
        const result = await send(await asParent(), [{ op: 'PUT', table: 'chore_completions', id: id(40), data: { chore_id: DISHES, completed_by: ELI } }]);
        expect(result.outcome).toMatchObject({ ok: false, reason: 'invalid', table: 'chore_completions' });
    });
});

describe('a write overtaken by another device', () => {
    it('is refused as a conflict when what it points at has gone', async () => {
        await database.sql.query(`DELETE FROM chores WHERE id = $1`, [LAUNDRY]);
        const result = await send(await asEli(), completing(ELI, { completionId: id(40), chore: LAUNDRY }));
        expect(result.outcome).toMatchObject({ ok: false, reason: 'conflict', table: 'chore_completions' });
    });

    it('is refused as a conflict when its place is already taken', async () => {
        const eli = await asEli();
        // One person has one countdown a day, and two devices each started it while offline.
        const start = (runId: string): DeviceOperation[] => [{ op: 'PUT', table: 'countdown_runs', id: runId, data: { family_member_id: ELI, day: DAY, status: 'running', started_at: NOON, skipped_chore_ids: '[]' } }];
        await send(eli, start(id(40)));
        const result = await send(eli, start(id(41)));
        expect(result.outcome).toMatchObject({ ok: false, reason: 'conflict' });
        expect(await rows(`SELECT id FROM countdown_runs`)).toEqual([{ id: id(40) }]);
    });
});

describe('money', () => {
    const SAVINGS = id(200);
    const SPENDING = id(201);
    const FAYS = id(202);
    beforeEach(async () => {
        await database.sql.exec(`
            INSERT INTO allowance_envelopes (id, family_member_id, name) VALUES ('${SAVINGS}', '${ELI}', 'Savings'), ('${SPENDING}', '${ELI}', 'Spending'), ('${FAYS}', '${FAY}', 'Savings');
            INSERT INTO envelope_balances (envelope_id, currency, amount) VALUES ('${SAVINGS}', 'USD', 12.5);
            UPDATE family_members SET default_envelope_id = '${SAVINGS}' WHERE id = '${ELI}';
        `);
    });
    const envelope = async (envelopeId: string) => (await rows(`SELECT name, goal_amount, goal_currency FROM allowance_envelopes WHERE id = $1`, [envelopeId]))[0];
    const chosen = async (memberId: string) => (await rows(`SELECT default_envelope_id FROM family_members WHERE id = $1`, [memberId]))[0].default_envelope_id;

    it('lets a kid say what their own envelope is called and saving for, and nobody else\'s', async () => {
        const eli = await asEli();
        expect((await send(eli, [{ op: 'PATCH', table: 'allowance_envelopes', id: SPENDING, data: { name: 'Bike', goal_amount: 120, goal_currency: 'USD' } }], { mutation: 'setEnvelopeGoal' })).outcome).toEqual({ ok: true });
        expect(await envelope(SPENDING)).toEqual({ name: 'Bike', goal_amount: 120, goal_currency: 'USD' });

        expect((await send(eli, [{ op: 'PATCH', table: 'allowance_envelopes', id: FAYS, data: { name: 'Mine now' } }], { mutation: 'renameEnvelope' })).outcome).toMatchObject({ ok: false, reason: 'not_yours' });
        expect((await envelope(FAYS)).name).toBe('Savings');
        expect((await send(await asParent(), [{ op: 'PATCH', table: 'allowance_envelopes', id: FAYS, data: { name: 'College' } }], { mutation: 'renameEnvelope' })).outcome).toEqual({ ok: true });
    });

    it('lets a kid choose which of their own envelopes is their default, and never one of someone else\'s', async () => {
        const eli = await asEli();
        expect((await send(eli, [{ op: 'PATCH', table: 'family_members', id: ELI, data: { default_envelope_id: SPENDING } }], { mutation: 'setDefaultEnvelope' })).outcome).toEqual({ ok: true });
        expect(await chosen(ELI)).toBe(SPENDING);

        // The rule lets a kid change their own row; the database is what knows whose envelope it is.
        expect((await send(eli, [{ op: 'PATCH', table: 'family_members', id: ELI, data: { default_envelope_id: FAYS } }], { mutation: 'setDefaultEnvelope' })).outcome).toMatchObject({ ok: false, reason: 'conflict' });
        expect((await send(eli, [{ op: 'PATCH', table: 'family_members', id: FAY, data: { default_envelope_id: FAYS } }], { mutation: 'setDefaultEnvelope' })).outcome).toMatchObject({ ok: false, reason: 'not_yours' });
        expect(await chosen(ELI)).toBe(SPENDING);
        expect(await chosen(FAY)).toBeNull();
        expect((await send(await asParent(), [{ op: 'PATCH', table: 'family_members', id: FAY, data: { default_envelope_id: FAYS } }], { mutation: 'setDefaultEnvelope' })).outcome).toEqual({ ok: true });
    });

    it.each([
        ['a balance', { op: 'PATCH', table: 'envelope_balances', id: `${SAVINGS}.USD`, data: { amount: 1000 } }, 'invalid'],
        ['a new balance', { op: 'PUT', table: 'envelope_balances', id: `${SAVINGS}.STARS`, data: { envelope_id: SAVINGS, currency: 'STARS', amount: 50 } }, 'invalid'],
        ['a ledger row', { op: 'PUT', table: 'allowance_transactions', id: id(210), data: { envelope_id: SAVINGS, transaction_type: 'deposit', amount: 1000, currency: 'USD' } }, 'invalid'],
        ['whose envelope it is', { op: 'PATCH', table: 'allowance_envelopes', id: FAYS, data: { family_member_id: ELI } }, 'invalid'],
        ['an envelope archived', { op: 'PATCH', table: 'allowance_envelopes', id: SAVINGS, data: { archived_at: NOON } }, 'invalid'],
        ['a new envelope', { op: 'PUT', table: 'allowance_envelopes', id: id(203), data: { name: 'Extra' } }, 'not_allowed'],
        ['an envelope deleted', { op: 'DELETE', table: 'allowance_envelopes', id: SPENDING }, 'not_allowed'],
    ] as Array<[string, DeviceOperation, string]>)('is the server\'s to write: a device is refused %s, a parent\'s included', async (_what, operation, reason) => {
        for (const session of [await asParent(), await asEli()]) {
            expect((await send(session, [operation], { mutation: 'tamper' })).outcome).toMatchObject({ ok: false, reason });
        }
        expect(await rows(`SELECT envelope_id, currency, amount FROM envelope_balances`)).toEqual([{ envelope_id: SAVINGS, currency: 'USD', amount: 12.5 }]);
        expect(await rows(`SELECT 1 FROM allowance_transactions`)).toEqual([]);
        expect(await rows(`SELECT id, family_member_id, archived_at FROM allowance_envelopes ORDER BY id`)).toEqual([
            { id: SAVINGS, family_member_id: ELI, archived_at: null }, { id: SPENDING, family_member_id: ELI, archived_at: null }, { id: FAYS, family_member_id: FAY, archived_at: null },
        ]);
    });
});

describe('two rows that name each other', () => {
    const RULE = id(320);
    const FIRST = id(321);
    const rule: DeviceOperation = { op: 'PUT', table: 'family_rules', id: RULE, data: { title: 'Screens', sort_order: 1, is_archived: 0, active_version_id: FIRST, created_at: NOON, updated_at: NOON } };
    const version = (versionId: string, ruleId: string, number: number): DeviceOperation => ({ op: 'PUT', table: 'family_rule_versions', id: versionId, data: { rule_id: ruleId, version_number: number, rich_text_content: '<p>One hour a day.</p>', created_by: DANA, created_at: NOON } });

    it('go in together, in one transaction, whichever comes first', async () => {
        expect((await send(await asParent(), [rule, version(FIRST, RULE, 1)], { mutation: 'createRule' })).outcome).toEqual({ ok: true });
        expect(await rows(`SELECT r.title, v.version_number FROM family_rules r JOIN family_rule_versions v ON v.id = r.active_version_id`)).toEqual([{ title: 'Screens', version_number: 1 }]);
    });

    it('are refused together when one names a row that never comes, and nothing is left behind', async () => {
        // A rule whose version is not in the transaction. The database finds out only at the end.
        const result = await send(await asParent(), [rule], { mutation: 'createRule' });
        expect(result.outcome).toMatchObject({ ok: false, reason: 'conflict' });
        expect(await rows(`SELECT 1 FROM family_rules`)).toEqual([]);
        expect(await rows(`SELECT reason, mutation FROM write_refusals`)).toEqual([{ reason: 'conflict', mutation: 'createRule' }]);
    });

    it('keep a rule\'s words as they were: a version is added by a parent and never changed or removed', async () => {
        const dana = await asParent();
        await send(dana, [rule, version(FIRST, RULE, 1)], { mutation: 'createRule' });
        expect((await send(dana, [version(id(322), RULE, 2), { op: 'PATCH', table: 'family_rules', id: RULE, data: { active_version_id: id(322) } }], { mutation: 'editRule' })).outcome).toEqual({ ok: true });
        expect((await send(dana, [{ op: 'PATCH', table: 'family_rule_versions', id: FIRST, data: { rich_text_content: '<p>Ten hours a day.</p>' } }], { mutation: 'tamper' })).outcome).toMatchObject({ ok: false, reason: 'not_allowed' });
        expect((await send(dana, [{ op: 'DELETE', table: 'family_rule_versions', id: FIRST }], { mutation: 'tamper' })).outcome).toMatchObject({ ok: false, reason: 'not_allowed' });
        expect((await send(await asEli(), [version(id(323), RULE, 3)], { mutation: 'editRule' })).outcome).toMatchObject({ ok: false, reason: 'not_allowed' });
        expect(await rows(`SELECT version_number, rich_text_content FROM family_rule_versions ORDER BY version_number`)).toEqual([
            { version_number: 1, rich_text_content: '<p>One hour a day.</p>' }, { version_number: 2, rich_text_content: '<p>One hour a day.</p>' },
        ]);
    });
});

describe('a calendar event', () => {
    const EVENT = id(510);
    const weekly: DeviceOperation = { op: 'PUT', table: 'calendar_items', id: EVENT, data: {
        title: 'Piano lesson', starts_at: '2026-03-09T10:15:00.000Z', ends_at: '2026-03-09T11:00:00.000Z', time_zone: 'Asia/Kathmandu', rrule: 'FREQ=WEEKLY;BYDAY=MO',
        // One occurrence named as iCalendar names it, and one piece of text chosen to break a list that was put together by hand.
        exdates: JSON.stringify(['2026-03-16T16:00:00', 'a "quoted", {braced} one']), rdates: '[]', alarms: JSON.stringify([{ action: 'DISPLAY', trigger: '-PT15M' }]),
    } };

    it('is written by a parent with its list of occurrences whole, whatever the text in it', async () => {
        expect((await send(await asParent(), [weekly, { op: 'PUT', table: 'calendar_item_members', id: `${EVENT}.${ELI}`, data: {} }], { mutation: 'createEvent' })).outcome).toEqual({ ok: true });
        expect(await rows(`SELECT rrule, exdates, rdates, alarms, status, transparency, start_date FROM calendar_items`)).toEqual([{
            rrule: 'FREQ=WEEKLY;BYDAY=MO', exdates: ['2026-03-16T16:00:00', 'a "quoted", {braced} one'], rdates: [], alarms: [{ action: 'DISPLAY', trigger: '-PT15M' }], status: 'confirmed', transparency: 'opaque', start_date: null,
        }]);
        expect(await rows(`SELECT family_member_id FROM calendar_item_members`)).toEqual([{ family_member_id: ELI }]);
    });

    it('is not a kid\'s to write, and cannot be both a day\'s event and a timed one', async () => {
        expect((await send(await asEli(), [weekly], { mutation: 'createEvent' })).outcome).toMatchObject({ ok: false, reason: 'not_allowed' });
        const both: DeviceOperation = { ...weekly, data: { ...weekly.data, start_date: '2026-03-09', end_date: '2026-03-10' } };
        expect((await send(await asParent(), [both], { mutation: 'createEvent' })).outcome).toMatchObject({ ok: false, reason: 'invalid', table: 'calendar_items' });
        expect(await rows(`SELECT 1 FROM calendar_items`)).toEqual([]);
    });
});

describe('what a parent writes', () => {
    it('reaches each kind of column in the form the database keeps it', async () => {
        const result = await send(await asParent(), [
            { op: 'PUT', table: 'settings', id: 'dashboardTheme', data: { value: '"dark"' } },
            { op: 'PATCH', table: 'chores', id: DISHES, data: { exdates: '["2026-03-11","2026-03-10"]', timing_mode: 'before_time', timing_time: '07:30', pause_state: '{"mode":"bounded"}' } },
            { op: 'PATCH', table: 'chore_versions', id: `${DISHES}.2026-01-01`, data: { assignee_ids: JSON.stringify([ELI, DANA]), is_joint: 1 } },
        ]);

        expect(result.outcome).toEqual({ ok: true });
        expect(await rows(`SELECT value FROM settings`)).toEqual([{ value: 'dark' }]);
        expect((await rows(`SELECT exdates, timing_mode, timing_time, pause_state, is_joint, assignee_ids FROM chores JOIN chore_versions ON chore_id = id WHERE id = $1`, [DISHES]))[0]).toEqual({
            exdates: ['2026-03-11', '2026-03-10'], timing_mode: 'before_time', timing_time: '07:30:00', pause_state: { mode: 'bounded' }, is_joint: true, assignee_ids: [ELI, DANA],
        });
    });

    it('is refused when a kid sends it', async () => {
        const result = await send(await asEli(), [{ op: 'PUT', table: 'settings', id: 'dashboardTheme', data: { value: '"dark"' } }]);
        expect(result.outcome).toMatchObject({ ok: false, reason: 'not_allowed', table: 'settings' });
    });
});

describe('when the server is not taking writes', () => {
    it('refuses nothing and applies nothing, so the device keeps the transaction and tries again', async () => {
        await database.sql.query(`UPDATE installation SET writes_frozen = true`);
        await expect(send(await asEli(), completing(ELI))).rejects.toBeInstanceOf(WritesFrozenError);
        expect(await rows(`SELECT 1 FROM sync_uploads`)).toEqual([]);
    });

    it('turns away a device whose database was made from data that has since been replaced', async () => {
        await database.sql.query(`UPDATE installation SET data_generation = 2`);
        await expect(send(await asEli(), completing(ELI))).rejects.toBeInstanceOf(GenerationChangedError);
    });
});

describe('POST /api/sync/upload', () => {
    const post = (sessionToken: string | null, body: unknown) => POST(deviceRequest('/api/sync/upload', { body, sessionToken }));
    const tokenFor = async (principal: Principal) => createSession(database.db, principal);

    it('answers a refusal with 200, because it is an answer and not a reason to try again', async () => {
        const { token } = await tokenFor({ type: 'kid', familyMemberId: ELI });
        const response = await post(token, transaction(completing(FAY, { completionId: id(40) })));
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ ok: false, reason: 'not_yours', table: 'chore_completions', rowId: id(40), replayed: false });
    });

    it('needs a session, and takes one that is draining but not one that has ended', async () => {
        expect((await post(null, transaction(completing(ELI)))).status).toBe(401);

        const draining = await tokenFor({ type: 'parent', familyMemberId: DANA });
        await drainSession(database.db, draining.session.id);
        const sent = await post(draining.token, transaction(completing(ELI, { completionId: id(40), markedBy: DANA })));
        expect(await sent.json()).toMatchObject({ ok: true });
        expect(await completion(id(40))).toMatchObject({ marked_by: DANA, allowance_awarded: false });

        await endSession(database.db, draining.session.id);
        const ended = await post(draining.token, transaction(completing(ELI)));
        expect([ended.status, (await ended.json()).code]).toEqual([401, 'session_ended']);
    });

    it('says to try again later when writes are frozen, and that the data has been replaced when it has', async () => {
        const { token } = await tokenFor({ type: 'kid', familyMemberId: ELI });
        await database.sql.query(`UPDATE installation SET writes_frozen = true`);
        const frozen = await post(token, transaction(completing(ELI)));
        expect([frozen.status, frozen.headers.get('retry-after')]).toEqual([503, '30']);

        await database.sql.query(`UPDATE installation SET writes_frozen = false, data_generation = 2`);
        const replaced = await post(token, transaction(completing(ELI)));
        expect([replaced.status, (await replaced.json()).code]).toEqual([409, 'generation_changed']);
    });

    it('turns away what is not an uploaded transaction at all', async () => {
        const { token } = await tokenFor({ type: 'kid', familyMemberId: ELI });
        for (const body of [{}, { ...transaction(completing(ELI)), uploadId: 'short' }, { ...transaction(completing(ELI)), dataGeneration: '1' }]) {
            expect((await post(token, body)).status).toBe(400);
        }
        expect(await rows(`SELECT 1 FROM sync_uploads`)).toEqual([]);
    });

    // A device sends its oldest change until it is answered for. An error would hold up everything after it for ever.
    it('refuses a change that can never be applied, so that the next one arrives', async () => {
        const { token } = await tokenFor({ type: 'kid', familyMemberId: ELI });
        const tooMany = Array.from({ length: 2001 }, (_, n): DeviceOperation => ({ op: 'PATCH', table: 'chore_completions', id: id(5000 + n), data: { completed_at: NOON } }));
        const never: Array<[unknown, string]> = [
            [transaction(tooMany), 'too_large'],
            [transaction([]), 'invalid'],
            [{ ...transaction([]), operations: 'none' }, 'invalid'],
            [{ ...transaction(completing(ELI)), mutation: 'DROP TABLE' }, 'invalid'],
            [transaction([{ op: 'PATCH', table: 'chore_completions', id: 'not-an-id', data: { completed_at: null } }, { op: 'PUT', table: 'history_events', id: id(700), data: { metadata: JSON.stringify({ undo: { id: 'not-an-id', at: NOON } }) } }], { mutation: 'undoChore' }), 'invalid'],
        ];
        for (const [body, reason] of never) {
            const answer = await post(token, body);
            expect(answer.status).toBe(200);
            expect(await answer.json()).toMatchObject({ ok: false, reason, replayed: false });
            expect(await (await post(token, body)).json()).toMatchObject({ ok: false, reason, replayed: true });
        }
        expect((await rows(`SELECT family_member_id, reason FROM write_refusals ORDER BY refused_at`)).map((row) => [row.family_member_id, row.reason])).toEqual(never.map(([, reason]) => [ELI, reason]));

        expect(await (await post(token, transaction(tooMany.slice(1)))).json()).toMatchObject({ ok: true });
        expect(await (await post(token, transaction(completing(ELI)))).json()).toMatchObject({ ok: true });
        expect(await rows(`SELECT completed_by FROM chore_completions`)).toEqual([{ completed_by: ELI }]);
    });
});
