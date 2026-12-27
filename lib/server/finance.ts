import 'server-only';

import { createHash, randomUUID } from 'crypto';
import { sql, type Transaction } from 'kysely';
import type { AllowanceSettlementResult, AllowanceVersionResult, FinanceRequest, FinanceResult, ReconcileResult, WithdrawalOutcome } from '@family-organizer/data/finance/types';
import { allowanceRule, upForGrabsClaims } from '@family-organizer/data/chores/allowance';
import { dayToDate } from '@family-organizer/data/chores/family-day';
import { basePartsOf, memberPeriods, versionOn, type AllowanceSchedule, type ScheduledPeriod } from '@family-organizer/data/chores/payday';
import {
    addAmounts,
    baseOf,
    fractionOf,
    reviewPeriod,
    roundAmount,
    sameAmounts,
    settlementLedgerKey,
    tidyAmounts,
    unitPrecision,
    type PeriodBase,
    type PeriodEvidence,
    type PeriodReview,
    type UnitAmounts,
} from '@family-organizer/data/chores/settlement';
import type { Day } from '@family-organizer/data/chores/types';
import { termsOn, worthOf } from '@family-organizer/data/chores/versions';
import { WRITES_FROZEN_MESSAGE } from '@family-organizer/data/session/check-in';
import { isParent, type Principal } from '@family-organizer/data/session/principal';
import type { Database } from '@/db/types';
import { createAllowanceDistributionHistoryId, createAllowanceSettlementTransactionId } from '@/lib/allowance-distribution-key';
import { readAllowanceVersions, readChoresForSettlement, readPeriodEvidence } from './allowance-evidence';
import { jsonb, type AppDatabase } from './db';
import { householdDay } from './family-day';
import { recordHistory } from './history';
import { writesAreFrozen } from './installation';

// Money (docs/powersync-migration.md, "Money is written only by the server").
//
// Every change to a ledger or a balance is made here and nowhere else. One request is one database transaction. It
// locks the rows it is about to read and write — members first, then envelopes, each in id order, which is the one
// order every request takes them in — checks what it finds, and writes the ledger row and the balance together.
// Two requests for one envelope wait for each other in the database, so this holds however many servers run.

/** A request that cannot be carried out, with the HTTP status that says why. The message is for the person. */
export class FinanceError extends Error {
    constructor(
        message: string,
        readonly status = 400,
        /** What the page can do about it, when that is more than say so: `stale` means look again. */
        readonly code: string | null = null
    ) {
        super(message);
        this.name = 'FinanceError';
    }
}

type Trx = Transaction<Database>;

interface Actor {
    memberId: string;
    isParent: boolean;
}

interface Member {
    id: string;
    name: string;
    default_envelope_id: string | null;
}

interface Envelope {
    id: string;
    family_member_id: string | null;
    name: string;
}

/** A balance that differs from its ledger by less than this is the same balance. */
const TOLERANCE = 0.001;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---- What a request must be ----

function text(value: unknown, label: string): string {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (!trimmed) throw new FinanceError(`${label} is required.`);
    return trimmed;
}

function id(value: unknown, label: string): string {
    const given = text(value, label);
    if (!UUID.test(given)) throw new FinanceError(`${label} is not an id.`);
    return given.toLowerCase();
}

function positive(value: unknown, what: string): number {
    const amount = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(amount)) throw new FinanceError('Amount must be a finite number.');
    if (amount <= 0) throw new FinanceError(`${what} amount must be positive.`);
    return amount;
}

const currencyCode = (value: unknown) => text(value, 'Currency').toUpperCase();
const optionalText = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null);

function actorOf(principal: Principal): Actor {
    // The shared kid session is nobody in particular, and money is always somebody's.
    if (!principal.familyMemberId) throw new FinanceError('Sign in as yourself to change money.', 403);
    return { memberId: principal.familyMemberId, isParent: isParent(principal) };
}

function mustBeParent(actor: Actor) {
    if (!actor.isParent) throw new FinanceError('Parent access required.', 403);
}

/** A deposit is money from outside, such as a birthday gift, and a parent is who says that it has come in. */
function mayDeposit(actor: Actor) {
    if (!actor.isParent) throw new FinanceError('Only a parent can deposit money.', 403);
}

function mustActFor(actor: Actor, memberId: string) {
    if (!actor.isParent && actor.memberId !== memberId) throw new FinanceError('You can only change your own envelopes.', 403);
}

// ---- How an entry in the family's history reads ----

function possessive(name: string | null | undefined): string {
    const trimmed = (name ?? '').trim();
    if (!trimmed) return '';
    return /s$/i.test(trimmed) ? `${trimmed}'` : `${trimmed}'s`;
}

function envelopeLabel(envelope: Envelope, owner: Member | null): string {
    const whose = possessive(owner?.name);
    return whose ? `${whose} ${envelope.name}` : envelope.name;
}

/** An amount as a person reads it. A unit that is not a currency, such as stars, is written out. */
function amountText(amount: number, currency: string): string {
    try {
        return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(Math.abs(amount));
    } catch {
        return `${Math.abs(amount).toLocaleString('en-US')} ${currency}`;
    }
}

// ---- Rows, read under a lock ----

/** Locks members without stopping anyone naming them, which every ledger row and history entry does. */
async function lockMembers(trx: Trx, ids: readonly string[]): Promise<Map<string, Member>> {
    if (ids.length === 0) return new Map();
    const rows = await trx
        .selectFrom('family_members')
        .select(['id', 'name', 'default_envelope_id'])
        .where('id', 'in', Array.from(new Set(ids)))
        .orderBy('id')
        .forNoKeyUpdate()
        .execute();
    return new Map(rows.map((row) => [row.id, row]));
}

/** Locks envelopes that are in use. One that is missing or archived is not found. */
async function lockEnvelopes(trx: Trx, ids: readonly string[]): Promise<Map<string, Envelope>> {
    const wanted = Array.from(new Set(ids));
    const rows = await trx
        .selectFrom('allowance_envelopes')
        .select(['id', 'family_member_id', 'name'])
        .where('id', 'in', wanted)
        .where('archived_at', 'is', null)
        .orderBy('id')
        .forUpdate()
        .execute();
    if (rows.length !== wanted.length) throw new FinanceError('Active envelope not found.', 404);
    return new Map(rows.map((row) => [row.id, row]));
}

/** Locks every envelope a member has in use, in the order they are offered when one must be picked. */
async function lockEnvelopesOf(trx: Trx, memberId: string): Promise<Envelope[]> {
    const rows = await trx
        .selectFrom('allowance_envelopes')
        .select(['id', 'family_member_id', 'name'])
        .where('family_member_id', '=', memberId)
        .where('archived_at', 'is', null)
        .orderBy('id')
        .forUpdate()
        .execute();
    return rows.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/** Whose envelopes these are, read without a lock: enough to know which members to lock before them. */
async function ownersOf(trx: Trx, envelopeIds: readonly string[]): Promise<string[]> {
    const rows = await trx.selectFrom('allowance_envelopes').select('family_member_id').where('id', 'in', Array.from(new Set(envelopeIds))).execute();
    return rows.map((row) => row.family_member_id).filter((owner): owner is string => owner !== null);
}

async function namesOf(trx: Trx, memberIds: ReadonlyArray<string | null>): Promise<Map<string, Member>> {
    const ids = Array.from(new Set(memberIds.filter((memberId): memberId is string => memberId !== null)));
    if (ids.length === 0) return new Map();
    const rows = await trx.selectFrom('family_members').select(['id', 'name', 'default_envelope_id']).where('id', 'in', ids).execute();
    return new Map(rows.map((row) => [row.id, row]));
}

/** How many decimal places a unit is counted to, as the family has defined it. */
async function placesOf(trx: Trx, currency: string): Promise<number> {
    const defined = await trx
        .selectFrom('unit_definitions')
        .select(['is_monetary', 'decimal_places'])
        .where(sql<string>`upper(trim(code))`, '=', currency)
        .executeTakeFirst();
    return unitPrecision(currency, defined ? [{ code: currency, isMonetary: defined.is_monetary, decimalPlaces: defined.decimal_places }] : []);
}

/**
 * An amount someone typed, as its unit counts it. One that is finer than the unit is refused, because rounding it
 * would move a different amount from the one they asked for. What is left over from a sum of cents is not finer.
 */
async function wholeUnits(trx: Trx, amount: number, currency: string): Promise<number> {
    const places = await placesOf(trx, currency);
    const rounded = roundAmount(amount, places);
    if (rounded === 0 || Math.abs(rounded - amount) > 1e-6) {
        throw new FinanceError(places === 0 ? `${currency} is counted in whole numbers.` : `${currency} is counted to ${places} decimal places.`);
    }
    return rounded;
}

/** What an envelope holds of a currency, at the unit's precision, which is how every screen shows it. */
async function balanceOf(trx: Trx, envelopeId: string, currency: string): Promise<number> {
    const row = await trx.selectFrom('envelope_balances').select('amount').where('envelope_id', '=', envelopeId).where('currency', '=', currency).executeTakeFirst();
    return row ? roundAmount(row.amount, await placesOf(trx, currency)) : 0;
}

/**
 * Writes what an envelope holds of a currency, at the unit's precision: adding cents as doubles leaves a tail, and
 * a balance of 13.629999999999999 would not let go of its $13.63. An envelope has a row for each currency it holds
 * any of, so nothing is no row.
 */
async function setBalance(trx: Trx, envelopeId: string, currency: string, exact: number): Promise<void> {
    const amount = roundAmount(exact, await placesOf(trx, currency));
    if (amount === 0) {
        await trx.deleteFrom('envelope_balances').where('envelope_id', '=', envelopeId).where('currency', '=', currency).execute();
        return;
    }
    await trx
        .insertInto('envelope_balances')
        .values({ envelope_id: envelopeId, currency, amount })
        .onConflict((conflict) => conflict.columns(['envelope_id', 'currency']).doUpdateSet({ amount }))
        .execute();
}

interface LedgerEntry {
    id?: string;
    envelopeId: string;
    sourceEnvelopeId?: string;
    destinationEnvelopeId?: string;
    type: string;
    amount: number;
    currency: string;
    description: string;
    distributionKey?: string;
}

async function post(trx: Trx, actor: Actor, at: Date, entry: LedgerEntry): Promise<string> {
    const entryId = entry.id ?? randomUUID();
    await trx
        .insertInto('allowance_transactions')
        .values({
            id: entryId,
            envelope_id: entry.envelopeId,
            source_envelope_id: entry.sourceEnvelopeId ?? null,
            destination_envelope_id: entry.destinationEnvelopeId ?? null,
            transaction_type: entry.type,
            amount: entry.amount,
            currency: entry.currency,
            description: entry.description,
            created_by: actor.memberId,
            distribution_key: entry.distributionKey ?? null,
            created_at: at,
        })
        .execute();
    return entryId;
}

// ---- Envelopes ----

interface NewEnvelope {
    name: string;
    description: string | null;
    goalAmount: number | null;
    goalCurrency: string | null;
    isDefault: boolean;
}

/** Makes an envelope, with the ledger row every envelope begins with. The member is already locked. */
async function createEnvelope(trx: Trx, actor: Actor, at: Date, member: Member, envelope: NewEnvelope): Promise<string> {
    const envelopeId = randomUUID();
    await trx
        .insertInto('allowance_envelopes')
        .values({ id: envelopeId, family_member_id: member.id, name: envelope.name, description: envelope.description, goal_amount: envelope.goalAmount, goal_currency: envelope.goalCurrency })
        .execute();
    // A member with an envelope has a default: the first they are given, until another is chosen.
    const becomesDefault = envelope.isDefault || member.default_envelope_id === null;
    if (becomesDefault) await trx.updateTable('family_members').set({ default_envelope_id: envelopeId }).where('id', '=', member.id).execute();

    const opening = await post(trx, actor, at, { envelopeId, type: 'init', amount: 0, currency: 'USD', description: 'Envelope Created' });
    await recordHistory(trx, {
        occurredAt: at,
        domain: 'finance',
        actionType: 'envelope_created',
        summary: `Created envelope "${envelope.name}"`,
        source: 'manual',
        actorId: actor.memberId,
        affectedMemberIds: [member.id],
        allowanceTransactionId: opening,
        metadata: {
            envelopeId,
            envelopeName: envelope.name,
            isDefault: becomesDefault,
            goalAmount: envelope.goalAmount,
            goalCurrency: envelope.goalCurrency,
            ...(envelope.description ? { description: envelope.description } : {}),
        },
    });
    return envelopeId;
}

/** The envelope money goes into when nobody says: the member's default, or failing that one called Savings, or the first. */
function pickEnvelope(member: Member, envelopes: readonly Envelope[]): Envelope | null {
    return envelopes.find((envelope) => envelope.id === member.default_envelope_id) ?? envelopes.find((envelope) => envelope.name === 'Savings') ?? envelopes[0] ?? null;
}

async function lockMember(trx: Trx, memberId: string, missing: string): Promise<Member> {
    const member = (await lockMembers(trx, [memberId])).get(memberId);
    if (!member) throw new FinanceError(missing, 404);
    return member;
}

export async function createInitial(trx: Trx, actor: Actor, at: Date, request: Extract<FinanceRequest, { operation: 'create-initial' }>): Promise<string> {
    const memberId = id(request.familyMemberId, 'Family member ID');
    mustActFor(actor, memberId);
    const member = await lockMember(trx, memberId, 'Family member not found.');
    // Asked for twice, by a form and by a page that both found none, it is made once.
    const existing = pickEnvelope(member, await lockEnvelopesOf(trx, memberId));
    if (existing) {
        if (member.default_envelope_id === null) await trx.updateTable('family_members').set({ default_envelope_id: existing.id }).where('id', '=', memberId).execute();
        return existing.id;
    }
    return createEnvelope(trx, actor, at, member, { name: 'Savings', description: null, goalAmount: null, goalCurrency: null, isDefault: true });
}

async function createNamed(trx: Trx, actor: Actor, at: Date, request: Extract<FinanceRequest, { operation: 'create-envelope' }>): Promise<string> {
    const memberId = id(request.familyMemberId, 'Family member ID');
    mustActFor(actor, memberId);
    const name = text(request.name, 'Envelope name');
    const goalAmount = request.goalAmount == null ? null : Number(request.goalAmount);
    const goalCurrency = optionalText(request.goalCurrency);
    if (goalAmount !== null && !(Number.isFinite(goalAmount) && goalAmount > 0)) throw new FinanceError('Goal amount must be positive if set.');
    if (goalAmount !== null && !goalCurrency) throw new FinanceError('Goal currency must be specified if goal amount is set.');
    const member = await lockMember(trx, memberId, 'Family member not found.');
    return createEnvelope(trx, actor, at, member, { name, description: optionalText(request.description), goalAmount, goalCurrency, isDefault: request.isDefault === true });
}

// ---- Money in, out and across ----

// Each answers with the id of a ledger row it wrote. The device that asked knows its new balance has arrived when that
// row has, because a transaction reaches a device whole.

async function depositOrWithdraw(trx: Trx, actor: Actor, at: Date, request: Extract<FinanceRequest, { operation: 'deposit' | 'withdraw' }>): Promise<string> {
    const isDeposit = request.operation === 'deposit';
    if (isDeposit) mayDeposit(actor);
    const envelopeId = id(request.envelopeId, 'Envelope ID');
    const asked = positive(request.amount, isDeposit ? 'Deposit' : 'Withdrawal');
    const currency = currencyCode(request.currency);
    const amount = await wholeUnits(trx, asked, currency);
    const description = optionalText(request.description) ?? (isDeposit ? 'Deposit' : 'Withdrawal');

    const envelope = (await lockEnvelopes(trx, [envelopeId])).get(envelopeId)!;
    if (!envelope.family_member_id) throw new FinanceError('Envelope owner not found.', 409);
    mustActFor(actor, envelope.family_member_id);
    const owner = (await namesOf(trx, [envelope.family_member_id])).get(envelope.family_member_id) ?? null;

    const held = await balanceOf(trx, envelopeId, currency);
    if (!isDeposit && held < amount) throw new FinanceError(`Insufficient ${currency} funds in ${envelope.name}. Available: ${held}, Tried: ${amount}`);
    await setBalance(trx, envelopeId, currency, isDeposit ? held + amount : held - amount);
    const entry = await post(trx, actor, at, { envelopeId, type: isDeposit ? 'deposit' : 'withdrawal', amount: isDeposit ? amount : -amount, currency, description });
    // A parent is who hands the money over. Until one agrees it is only set aside.
    const waits = !isDeposit && !actor.isParent;
    if (waits) await trx.insertInto('withdrawal_approvals').values({ id: entry }).execute();

    await recordHistory(trx, {
        occurredAt: at,
        domain: 'finance',
        actionType: isDeposit ? 'envelope_deposit' : 'envelope_withdrawal',
        summary: `${isDeposit ? 'Deposited' : waits ? 'Asked to withdraw' : 'Withdrew'} ${amountText(amount, currency)} ${isDeposit ? 'to' : 'from'} ${envelopeLabel(envelope, owner)}`,
        source: 'manual',
        actorId: actor.memberId,
        affectedMemberIds: [envelope.family_member_id],
        allowanceTransactionId: entry,
        metadata: { amount, currency, description, envelopeId, envelopeName: envelope.name, memberId: envelope.family_member_id, memberName: owner?.name ?? null },
    });
    return entry;
}

const DECIDED: Record<WithdrawalOutcome, { action: string; verb: string; summary: string }> = {
    agreed: { action: 'withdrawal_agreed', verb: 'agreed to', summary: 'Agreed to' },
    declined: { action: 'withdrawal_declined', verb: 'declined', summary: 'Declined' },
    canceled: { action: 'withdrawal_canceled', verb: 'took back', summary: 'Took back' },
};

/**
 * A parent agrees to a withdrawal that a kid made or declines it, or the kid takes it back. Answers with the ledger row
 * that put the money back, or with the withdrawal's own when it stands. Asked again it answers the same.
 */
async function decideWithdrawal(trx: Trx, actor: Actor, at: Date, request: Extract<FinanceRequest, { operation: 'withdraw-decide' }>): Promise<string> {
    const { outcome } = request;
    const withdrawalId = id(request.withdrawalId, 'Withdrawal ID');
    if (!Object.prototype.hasOwnProperty.call(DECIDED, outcome)) throw new FinanceError('Agree to it, decline it or take it back.');
    if (outcome !== 'canceled') mustBeParent(actor);
    const note = outcome === 'declined' ? optionalText(request.note) : null;

    const gone = () => new FinanceError('That withdrawal was not found.', 404);
    const withdrawal = await trx.selectFrom('allowance_transactions').select(['envelope_id', 'amount', 'currency', 'description', 'created_by']).where('id', '=', withdrawalId).executeTakeFirst();
    const [ownerId] = withdrawal ? await ownersOf(trx, [withdrawal.envelope_id]) : [];
    if (!withdrawal || !ownerId) throw gone();
    if (outcome === 'canceled' && withdrawal.created_by !== actor.memberId) throw new FinanceError('Only whoever asked for a withdrawal can take it back.', 403);

    const owner = await lockMember(trx, ownerId, 'Envelope owner not found.');
    const envelopes = await lockEnvelopesOf(trx, ownerId);
    const asked = await trx.selectFrom('withdrawal_approvals').selectAll().where('id', '=', withdrawalId).forUpdate().executeTakeFirst();
    if (!asked) throw gone();
    if (asked.outcome) {
        if (asked.outcome === outcome) return asked.returned_transaction_id ?? withdrawalId;
        const by = (await namesOf(trx, [asked.decided_by])).get(asked.decided_by ?? '')?.name ?? 'Someone';
        throw new FinanceError(`${by} already ${DECIDED[asked.outcome].verb} this withdrawal.`, 409, 'stale');
    }

    const [amount, currency] = [Math.abs(withdrawal.amount), withdrawal.currency];
    let returned: string | null = null;
    // It goes back where it came from, or into their default if that has been put away since.
    const envelope = envelopes.find((candidate) => candidate.id === withdrawal.envelope_id) ?? pickEnvelope(owner, envelopes);
    if (outcome !== 'agreed') {
        if (!envelope) throw new FinanceError(`${owner.name} has no envelope to put it back into.`, 409);
        await setBalance(trx, envelope.id, currency, (await balanceOf(trx, envelope.id, currency)) + amount);
        returned = await post(trx, actor, at, { envelopeId: envelope.id, type: 'withdrawal-returned', amount, currency, description: withdrawal.description });
    }
    await trx.updateTable('withdrawal_approvals').set({ outcome, decided_by: actor.memberId, decided_at: at, note, returned_transaction_id: returned }).where('id', '=', withdrawalId).execute();
    await recordHistory(trx, {
        occurredAt: at,
        domain: 'finance',
        actionType: DECIDED[outcome].action,
        summary: `${DECIDED[outcome].summary} ${possessive(owner.name)} withdrawal of ${amountText(amount, currency)}`,
        source: 'manual',
        actorId: actor.memberId,
        affectedMemberIds: [ownerId],
        allowanceTransactionId: returned ?? withdrawalId,
        metadata: { amount, currency, withdrawalId, envelopeId: envelope?.id ?? null, envelopeName: envelope?.name ?? null, memberId: ownerId, memberName: owner.name, ...(note ? { description: note } : {}) },
    });
    return returned ?? withdrawalId;
}

async function transfer(trx: Trx, actor: Actor, at: Date, request: Extract<FinanceRequest, { operation: 'transfer' | 'transfer-person' }>): Promise<string> {
    const betweenPeople = request.operation === 'transfer-person';
    const sourceId = id(request.sourceEnvelopeId, 'Source envelope ID');
    const destinationId = id(request.destinationEnvelopeId, 'Destination envelope ID');
    const asked = positive(request.amount, 'Transfer');
    const currency = currencyCode(request.currency);
    if (sourceId === destinationId) throw new FinanceError('Cannot transfer funds to the same envelope.');
    const amount = await wholeUnits(trx, asked, currency);

    const envelopes = await lockEnvelopes(trx, [sourceId, destinationId]);
    const [source, destination] = [envelopes.get(sourceId)!, envelopes.get(destinationId)!];
    if (!source.family_member_id || !destination.family_member_id) throw new FinanceError('Envelope owner not found.', 409);
    mustActFor(actor, source.family_member_id);
    if (!betweenPeople && source.family_member_id !== destination.family_member_id) {
        throw new FinanceError('Envelope transfers must stay within one family member.', 409);
    }
    const owners = await namesOf(trx, [source.family_member_id, destination.family_member_id]);
    const [sender, recipient] = [owners.get(source.family_member_id) ?? null, owners.get(destination.family_member_id) ?? null];

    const held = await balanceOf(trx, sourceId, currency);
    if (held < amount) {
        throw new FinanceError(
            betweenPeople ? `Insufficient ${currency} funds in source envelope (${source.name}). Available: ${held}, Tried: ${amount}` : `Insufficient ${currency} funds in ${source.name}.`
        );
    }
    const description = betweenPeople
        ? (optionalText(request.description) ?? `Transfer from ${sender?.name ?? 'other member'} to ${recipient?.name ?? 'other member'}`)
        : `Transfer from ${source.name} to ${destination.name}`;

    await setBalance(trx, sourceId, currency, held - amount);
    await setBalance(trx, destinationId, currency, (await balanceOf(trx, destinationId, currency)) + amount);
    // Each side of a transfer has a row of its own, and each row says where the money came from and went.
    const both = { sourceEnvelopeId: sourceId, destinationEnvelopeId: destinationId, currency, description };
    const out = await post(trx, actor, at, { ...both, envelopeId: sourceId, type: betweenPeople ? 'transfer-out-person' : 'transfer-out', amount: -amount });
    await post(trx, actor, at, { ...both, envelopeId: destinationId, type: betweenPeople ? 'transfer-in-person' : 'transfer-in', amount });

    const names = betweenPeople
        ? { sourceEnvelopeId: sourceId, sourceEnvelopeName: source.name, destinationEnvelopeId: destinationId, destinationEnvelopeName: destination.name, sourceMemberId: sender?.id ?? null, sourceMemberName: sender?.name ?? null, destinationMemberId: recipient?.id ?? null, destinationMemberName: recipient?.name ?? null }
        : { fromEnvelopeId: sourceId, fromEnvelopeName: source.name, toEnvelopeId: destinationId, toEnvelopeName: destination.name, fromMemberId: sender?.id ?? null, fromMemberName: sender?.name ?? null, toMemberId: recipient?.id ?? null, toMemberName: recipient?.name ?? null };
    await recordHistory(trx, {
        occurredAt: at,
        domain: 'finance',
        actionType: betweenPeople ? 'person_transfer' : 'envelope_transfer',
        summary: `Transferred ${amountText(amount, currency)} from ${envelopeLabel(source, sender)} to ${envelopeLabel(destination, recipient)}`,
        source: 'manual',
        actorId: actor.memberId,
        affectedMemberIds: [source.family_member_id, destination.family_member_id],
        allowanceTransactionId: out,
        metadata: { amount, currency, description, ...names },
    });
    return out;
}

async function archive(trx: Trx, actor: Actor, at: Date, request: Extract<FinanceRequest, { operation: 'archive' }>): Promise<null> {
    mustBeParent(actor);
    const envelopeId = id(request.envelopeId, 'Envelope ID');
    const targetId = id(request.transferToEnvelopeId, 'Envelope to transfer to');
    const newDefaultId = request.newDefaultEnvelopeId ? id(request.newDefaultEnvelopeId, 'New default envelope ID') : null;
    if (envelopeId === targetId) throw new FinanceError('Cannot transfer funds to the envelope being deleted.');

    const [ownerId] = await ownersOf(trx, [envelopeId]);
    if (!ownerId) throw new FinanceError('Active envelope not found.', 404);
    const member = await lockMember(trx, ownerId, 'Envelope owner not found.');
    const inUse = await lockEnvelopesOf(trx, ownerId);
    const envelope = inUse.find((candidate) => candidate.id === envelopeId);
    const target = inUse.find((candidate) => candidate.id === targetId);
    if (!envelope) throw new FinanceError('Active envelope not found.', 404);
    if (!target) throw new FinanceError('Archived funds must move to an envelope owned by the same member.', 409);
    if (newDefaultId && !inUse.some((candidate) => candidate.id === newDefaultId)) throw new FinanceError('The new default envelope must belong to the same member.', 409);
    const isDefault = member.default_envelope_id === envelopeId;
    if (isDefault && !newDefaultId) throw new FinanceError('Must specify a new default envelope when deleting the default.');
    if (isDefault && newDefaultId === envelopeId) throw new FinanceError('New default cannot be the deleted envelope.');

    // Everything moves, a debt included, so that archiving cannot change what the member has in all.
    const description = `Transfer from deleted envelope ${envelope.name} to ${target.name}`;
    const held = await trx.selectFrom('envelope_balances').select(['currency', 'amount']).where('envelope_id', '=', envelopeId).orderBy('currency').execute();
    for (const { currency, amount: exact } of held) {
        const amount = roundAmount(exact, await placesOf(trx, currency));
        if (amount === 0) continue;
        const both = { sourceEnvelopeId: envelopeId, destinationEnvelopeId: targetId, currency, description };
        await post(trx, actor, at, { ...both, envelopeId, type: 'transfer-out', amount: -amount });
        await post(trx, actor, at, { ...both, envelopeId: targetId, type: 'transfer-in', amount });
        await setBalance(trx, targetId, currency, (await balanceOf(trx, targetId, currency)) + amount);
    }
    await trx.deleteFrom('envelope_balances').where('envelope_id', '=', envelopeId).execute();
    // The default moves before the envelope is put away: the database will not archive a default.
    if (isDefault) await trx.updateTable('family_members').set({ default_envelope_id: newDefaultId }).where('id', '=', ownerId).execute();
    await trx.updateTable('allowance_envelopes').set({ archived_at: at }).where('id', '=', envelopeId).execute();

    await recordHistory(trx, {
        occurredAt: at,
        domain: 'finance',
        actionType: 'envelope_deleted',
        summary: `Deleted ${envelopeLabel(envelope, member)}`,
        source: 'manual',
        actorId: actor.memberId,
        affectedMemberIds: [ownerId],
        metadata: {
            deletedEnvelopeId: envelopeId,
            deletedEnvelopeName: envelope.name,
            transferToEnvelopeId: targetId,
            transferToEnvelopeName: target.name,
            newDefaultEnvelopeId: isDefault ? newDefaultId : null,
            deletedMemberId: ownerId,
            deletedMemberName: member.name,
            transferToMemberId: ownerId,
            transferToMemberName: member.name,
        },
    });
    return null;
}

// ---- A balance against its ledger ----

/**
 * Replays the ledgers of envelopes that are already locked and rewrites a balance that disagrees with its own.
 * With both written in one transaction they should never disagree; this is for a row changed by hand.
 */
async function reconcileLocked(trx: Trx, envelopes: readonly Envelope[]): Promise<ReconcileResult> {
    const result: ReconcileResult = { fixedEnvelopeIds: [], unverifiableEnvelopeIds: [] };
    if (envelopes.length === 0) return result;
    const ids = envelopes.map((envelope) => envelope.id);
    const ledger = await trx
        .selectFrom('allowance_transactions')
        .select(['envelope_id', sql<string>`upper(trim(currency))`.as('currency'), sql<number>`sum(amount)::double precision`.as('total')])
        .where('envelope_id', 'in', ids)
        .groupBy(['envelope_id', sql`upper(trim(currency))`])
        .execute();
    const balances = await trx.selectFrom('envelope_balances').select(['envelope_id', 'currency', 'amount']).where('envelope_id', 'in', ids).execute();

    for (const envelope of envelopes) {
        const fromLedger = new Map(ledger.filter((row) => row.envelope_id === envelope.id && row.currency).map((row) => [row.currency, row.total]));
        const held = new Map<string, number>();
        for (const row of balances.filter((balance) => balance.envelope_id === envelope.id)) {
            const currency = row.currency.trim().toUpperCase();
            held.set(currency, (held.get(currency) ?? 0) + row.amount);
        }
        const hasLedger = ledger.some((row) => row.envelope_id === envelope.id);
        if (!hasLedger) {
            if (Array.from(held.values()).some((amount) => Math.abs(amount) > TOLERANCE)) result.unverifiableEnvelopeIds.push(envelope.id);
            continue;
        }
        const currencies = Array.from(new Set(Array.from(fromLedger.keys()).concat(Array.from(held.keys()))));
        // The ledger keeps every fraction it was ever written with, and a balance is kept at its unit's precision, so
        // the two may differ by up to half of the smallest amount there is.
        let agrees = true;
        for (const currency of currencies) {
            const allowed = 0.5 / 10 ** (await placesOf(trx, currency)) + TOLERANCE;
            if (Math.abs((held.get(currency) ?? 0) - (fromLedger.get(currency) ?? 0)) > allowed) agrees = false;
        }
        if (agrees) continue;
        await trx.deleteFrom('envelope_balances').where('envelope_id', '=', envelope.id).execute();
        for (const [currency, total] of Array.from(fromLedger)) await setBalance(trx, envelope.id, currency, total);
        result.fixedEnvelopeIds.push(envelope.id);
    }
    return result;
}

async function reconcile(trx: Trx, actor: Actor, request: Extract<FinanceRequest, { operation: 'reconcile' }>): Promise<ReconcileResult> {
    mustBeParent(actor);
    const memberId = id(request.familyMemberId, 'Family member ID');
    return reconcileLocked(trx, await lockEnvelopesOf(trx, memberId));
}

// ---- Allowance ----

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function day(value: unknown, label: string): Day {
    const given = text(value, label);
    if (!DAY.test(given) || Number.isNaN(Date.parse(`${given}T00:00:00Z`))) throw new FinanceError(`${label} is not a day.`);
    return given;
}

function amountsOf(value: unknown, label: string): UnitAmounts {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new FinanceError(`${label} must be amounts by unit.`);
    const amounts: UnitAmounts = {};
    for (const [unit, raw] of Object.entries(value as Record<string, unknown>)) {
        const amount = Number(raw);
        if (!Number.isFinite(amount)) throw new FinanceError(`${label} for ${unit} must be a finite number.`);
        amounts[currencyCode(unit)] = amount;
    }
    return amounts;
}

/** Each unit's precision, as the family has defined its units. */
async function precisionOf(trx: Trx): Promise<(unit: string) => number> {
    const units = await trx.selectFrom('unit_definitions').select(['code', 'is_monetary', 'decimal_places']).execute();
    const rules = units.map((row) => ({ code: row.code, isMonetary: row.is_monetary, decimalPlaces: row.decimal_places }));
    return (code: string) => unitPrecision(code, rules);
}

/** Refused because what the page showed is no longer so. Nothing was written; the page can look again. */
const stale = (message: string) => new FinanceError(`${message} Refresh to see where it stands now.`, 409, 'stale');

function describeSettlement(end: Day, revision: number): string {
    return revision === 0 ? `Allowance distribution for period ending ${end}` : `Allowance correction for period ending ${end}`;
}

function dayRange(start: Day, end: Day): string {
    const when = (value: Day) => new Date(`${value}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    return start === end ? when(start) : `${when(start)} – ${when(end)}`;
}

async function settleAllowance(trx: Trx, actor: Actor, at: Date, request: Extract<FinanceRequest, { operation: 'allowance-settle' }>): Promise<AllowanceSettlementResult> {
    mustBeParent(actor);
    const memberId = id(request.memberId, 'Family member ID');
    const requestId = id(request.requestId, 'Request ID');
    if (!Array.isArray(request.periods) || request.periods.length === 0) throw new FinanceError('At least one allowance period is required.');
    const periods = request.periods.map((period) => {
        const start = day(period?.periodStart, 'Period start');
        const end = day(period?.periodEnd, 'Period end');
        if (end < start) throw new FinanceError('A period cannot end before it starts.');
        const basis = Number(period.basis);
        if (!Number.isInteger(basis) || basis < -1) throw new FinanceError('A period needs the settlement it was worked out from.');
        if (period.outcome !== 'paid' && period.outcome !== 'skipped') throw new FinanceError('A period is paid or skipped.');
        const amount = period.amount == null ? null : Number(period.amount);
        if (amount !== null && !Number.isFinite(amount)) throw new FinanceError('Amount must be a finite number.');
        return { start, end, basis, expected: amountsOf(period.expected, 'What was offered'), outcome: period.outcome, amount, confirmDebit: period.confirmDebit === true };
    });
    if (new Set(periods.map((period) => period.start)).size !== periods.length) throw new FinanceError('A request settles each period once.');

    let member = await lockMember(trx, memberId, 'Family member not found.');

    // A request sent again, after an answer that never arrived, is answered as before.
    const already = await trx.selectFrom('allowance_settlements').selectAll().where('request_id', '=', requestId).where('outcome', '<>', 'legacy').orderBy('period_start').execute();
    if (already.length > 0) {
        if (already.some((row) => row.family_member_id !== memberId)) throw new FinanceError('That request was for someone else.', 409);
        const paid = already.map((row) => (row.paid as UnitAmounts) ?? {});
        return {
            settled: already.map((row, index) => ({ periodStart: row.period_start, revision: row.revision, outcome: row.outcome as 'paid' | 'skipped', paid: paid[index]! })),
            repeated: true,
            amountsByCurrency: addAmounts(...paid),
            envelopeId: member.default_envelope_id,
        };
    }

    const envelopes = await lockEnvelopesOf(trx, memberId);
    await reconcileLocked(trx, envelopes);
    const precision = await precisionOf(trx);
    const versions = await readAllowanceVersions(trx, memberId);
    const chores = await readChoresForSettlement(trx);
    const today = await householdDay(trx, at, { latest: true });
    const settledRanges = (await trx.selectFrom('allowance_settlements').select(['period_start', 'period_end']).where('family_member_id', '=', memberId).distinct().execute()).map(
        (row) => ({ periodStart: row.period_start, periodEnd: row.period_end })
    );

    type Settling = { period: (typeof periods)[number]; review: PeriodReview; evidence: PeriodEvidence; pay: UnitAmounts; edited: boolean; revision: number; schedule: { rrule: string | null; startDate: Day | null; delayDays: number | null } };
    const settling: Settling[] = [];
    for (const period of periods) {
        const read = await readPeriodEvidence(trx, memberId, period.start, period.end, chores);
        const settledAs = read.settlements[read.settlements.length - 1];
        if (settledAs && settledAs.periodEnd !== period.end) throw stale(`The period from ${period.start} was settled as ${dayRange(settledAs.periodStart, settledAs.periodEnd)}.`);

        // The base: the member's terms for its days now. A settled period keeps the part of a cycle it was.
        let base: PeriodBase;
        let scheduled: ScheduledPeriod | null = null;
        if (settledAs) {
            base = baseOf(basePartsOf(versions.terms, period.start, period.end, fractionOf(settledAs.baseParts ?? [])), precision);
        } else {
            scheduled = memberPeriods(memberId, versions, settledRanges, period.start, today).find((candidate) => candidate.periodStart === period.start) ?? null;
            if (!scheduled || scheduled.periodEnd !== period.end) {
                const overlapping = settledRanges.find((range) => range.periodStart <= period.end && range.periodEnd >= period.start);
                if (overlapping) throw stale(`${dayRange(period.start, period.end)} overlaps ${dayRange(overlapping.periodStart, overlapping.periodEnd)}, which was settled already.`);
                throw stale(`${member.name}'s allowance schedule has no period ${dayRange(period.start, period.end)}.`);
            }
            base = baseOf(scheduled.baseParts, precision);
        }
        const evidence: PeriodEvidence = { ...read, base };
        const review = reviewPeriod({ id: memberId }, evidence, precision);
        if (review.basis !== period.basis) throw stale(`The period ending ${period.end} has been settled since.`);
        if (review.kind === 'settled') throw stale(`Nothing is owed for the period ending ${period.end}.`);
        // A period never settled can be paid once its payday has come.
        if (review.kind === 'new' && scheduled && scheduled.state !== 'due') throw new FinanceError(`The period ending ${period.end} can be paid from ${scheduled.payableOn}.`, 409, 'not_due');
        if (!sameAmounts(review.due, period.expected, precision)) throw stale(`The work in the period ending ${period.end} has changed.`);

        let pay: UnitAmounts = period.outcome === 'paid' ? { ...review.due } : {};
        if (period.outcome === 'paid' && period.amount !== null) {
            if (!review.unit) throw new FinanceError(`${member.name} has no base allowance to pay an amount of your own in.`);
            pay[review.unit] = period.amount;
        }
        pay = tidyAmounts(pay, precision);
        const edited = period.outcome === 'paid' && !sameAmounts(pay, review.due, precision);
        if (Object.values(pay).some((amount) => amount < 0) && !period.confirmDebit) throw new FinanceError(`Confirm taking money back for the period ending ${period.end}.`, 409, 'confirm_debit');

        // The schedule it is recorded as a period of: its own, or, for a correction, the first's.
        let schedule: Settling['schedule'];
        if (scheduled) {
            schedule = scheduled.schedule;
        } else {
            const first = await trx.selectFrom('allowance_settlements').select(['allowance_rrule', 'allowance_start_date', 'payout_delay_days']).where('id', '=', settledAs!.id).executeTakeFirstOrThrow();
            schedule = { rrule: first.allowance_rrule, startDate: first.allowance_start_date, delayDays: first.payout_delay_days };
        }
        settling.push({ period, review, evidence, pay, edited, revision: review.kind === 'legacy' ? 1 : review.basis + 1, schedule });
    }

    // Where the money goes.
    const moving = addAmounts(...settling.map((entry) => entry.pay));
    let envelope = pickEnvelope(member, envelopes);
    if (Object.keys(tidyAmounts(moving, precision)).length > 0) {
        if (!envelope) {
            const envelopeId = await createEnvelope(trx, actor, at, member, { name: 'Savings', description: null, goalAmount: null, goalCurrency: null, isDefault: true });
            envelope = { id: envelopeId, family_member_id: memberId, name: 'Savings' };
            member = { ...member, default_envelope_id: envelopeId };
        } else if (member.default_envelope_id !== envelope.id) {
            await trx.updateTable('family_members').set({ default_envelope_id: envelope.id }).where('id', '=', memberId).execute();
        }
        for (const [currency, total] of Object.entries(moving)) {
            const held = await balanceOf(trx, envelope.id, currency);
            // Being paid always helps, even where it does not clear a debt. Only taking back needs the money to be there.
            if (total < 0 && held + total < -TOLERANCE) throw new FinanceError(`Insufficient funds. Available: ${held} ${currency}.`);
        }
    }

    const settled: AllowanceSettlementResult['settled'] = [];
    for (const { period, review, evidence, pay, edited, revision, schedule } of settling) {
        if (review.kind === 'legacy') {
            // The payment made before settlements were kept goes on record first, as what the review was against.
            await trx
                .insertInto('allowance_settlements')
                .values({ id: randomUUID(), family_member_id: memberId, period_start: period.start, period_end: period.end, revision: 0, outcome: 'legacy', unit: review.unit, entitlement: null, paid: jsonb(review.paid), created_by: actor.memberId, created_at: at, request_id: requestId })
                .execute();
        }
        const settlementId = randomUUID();
        await trx
            .insertInto('allowance_settlements')
            .values({
                id: settlementId,
                family_member_id: memberId,
                period_start: period.start,
                period_end: period.end,
                revision,
                outcome: period.outcome,
                unit: review.unit,
                allowance_rrule: schedule.rrule,
                allowance_start_date: schedule.startDate,
                payout_delay_days: schedule.delayDays,
                base_parts: jsonb(review.baseParts),
                assigned_weights: jsonb(review.assignedWeights),
                total_weight: review.totalWeight,
                completed_weight: review.completedWeight,
                entitlement: jsonb(review.entitlement),
                paid: jsonb(pay),
                edited,
                created_by: actor.memberId,
                created_at: at,
                request_id: requestId,
            })
            .execute();
        if (review.covered.length > 0) {
            await trx
                .insertInto('allowance_settlement_items')
                .values(
                    review.covered.map((item) => ({
                        settlement_id: settlementId,
                        completion_id: item.completionId,
                        chore_id: item.choreId,
                        date_due: item.dateDue,
                        done: item.done,
                        weight: item.weight,
                        reward_amount: item.rewardAmount,
                        reward_unit: item.rewardUnit,
                        reward_paid: item.rewardPaid,
                    }))
                )
                .execute();
            await trx.updateTable('chore_completions').set({ allowance_awarded: true }).where('id', 'in', review.covered.map((item) => item.completionId)).execute();
        }

        // Each fixed reward goes to one person. One this settlement pays is theirs from now on; one it no longer
        // counts is given back, so that whoever won it instead can be paid for it. A skip pays none and gives none back.
        const payments = new Map(evidence.rewardPayments.map((payment) => [`${payment.choreId}:${payment.dateDue}`, payment]));
        for (const item of period.outcome === 'paid' ? review.covered : []) {
            const payment = payments.get(`${item.choreId}:${item.dateDue}`);
            const settledHere = payment?.familyMemberId === memberId && payment.settlementId;
            if (item.rewardPaid && item.rewardAmount !== null && item.rewardUnit) {
                // Its reward may have been changed for the day since it was paid, and the difference is in this settlement.
                if (settledHere && (payment.amount !== item.rewardAmount || payment.unit !== item.rewardUnit)) {
                    await trx.updateTable('allowance_reward_payments').set({ amount: item.rewardAmount, unit: item.rewardUnit, settlement_id: settlementId }).where('chore_id', '=', item.choreId).where('date_due', '=', item.dateDue).execute();
                }
                if (payment) continue;
                await trx
                    .insertInto('allowance_reward_payments')
                    .values({ chore_id: item.choreId, date_due: item.dateDue, family_member_id: memberId, completion_id: item.completionId, amount: item.rewardAmount, unit: item.rewardUnit, settlement_id: settlementId, transaction_id: null, created_by: actor.memberId, created_at: at })
                    .execute();
            } else if (settledHere) {
                await trx.deleteFrom('allowance_reward_payments').where('chore_id', '=', item.choreId).where('date_due', '=', item.dateDue).execute();
            }
        }

        const description = describeSettlement(period.end, revision);
        for (const [currency, amount] of Object.entries(pay)) {
            const distributionKey = settlementLedgerKey(memberId, period.start, period.end, currency, revision);
            const entryId = createAllowanceSettlementTransactionId(distributionKey);
            await setBalance(trx, envelope!.id, currency, (await balanceOf(trx, envelope!.id, currency)) + amount);
            const type = amount < 0 ? 'allowance-withdrawal' : 'allowance-distribution';
            await post(trx, actor, at, { id: entryId, envelopeId: envelope!.id, type, amount, currency, description, distributionKey });
            await recordHistory(trx, {
                id: createAllowanceDistributionHistoryId(entryId),
                occurredAt: at,
                domain: 'finance',
                actionType: type,
                summary: `${amount < 0 ? 'Took back' : 'Deposited'} ${amountText(amount, currency)} ${revision === 0 ? 'for' : 'to put right'} ${possessive(member.name) || 'the'} allowance, ${dayRange(period.start, period.end)}`,
                source: 'manual',
                actorId: actor.memberId,
                affectedMemberIds: [memberId],
                allowanceTransactionId: entryId,
                metadata: { distributionKey, envelopeId: envelope!.id, settlementId, revision, periodStartDate: period.start, periodEndDate: period.end, amount, currency, edited },
            });
        }
        if (Object.keys(pay).length === 0) {
            await recordHistory(trx, {
                occurredAt: at,
                domain: 'finance',
                actionType: period.outcome === 'skipped' ? 'allowance-skipped' : 'allowance-settled',
                summary: `${period.outcome === 'skipped' ? 'Skipped' : 'Settled, with nothing to pay,'} ${possessive(member.name) || 'the'} allowance, ${dayRange(period.start, period.end)}`,
                source: 'manual',
                actorId: actor.memberId,
                affectedMemberIds: [memberId],
                metadata: { settlementId, revision, periodStartDate: period.start, periodEndDate: period.end },
            });
        }
        settled.push({ periodStart: period.start, revision, outcome: period.outcome, paid: pay });
    }

    return { settled, repeated: false, amountsByCurrency: tidyAmounts(moving, precision), envelopeId: envelope?.id ?? null };
}

/** A schedule as a parent set it: a rule that repeats without end from its first day, and a delay of whole days. */
function scheduleOf(value: unknown): AllowanceSchedule {
    const input = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
    const startDate = day(input.startDate, 'The first day of a cycle');
    const rrule = text(input.rrule, 'A schedule').replace(/^RRULE:/i, '').trim();
    const rule = allowanceRule(rrule, startDate);
    if (!rule || rule.options.freq > 3 || (rule.options.interval ?? 1) < 1 || /BY(HOUR|MINUTE|SECOND)=/i.test(rrule) || rule.options.count || rule.options.until) throw new FinanceError('A schedule repeats without end.');
    let paydays = 0;
    try {
        const first = rule.after(dayToDate(startDate), true);
        paydays = first && rule.after(first, false) ? 2 : 0;
    } catch {
        paydays = 0;
    }
    if (paydays < 2) throw new FinanceError('That schedule has no paydays.');
    const delayDays = Number(input.delayDays);
    if (!Number.isInteger(delayDays) || delayDays < 0 || delayDays > 366) throw new FinanceError('The days to wait before paying is a whole number, 0 or more.');
    return { rrule, startDate, delayDays };
}

function describeScheduleBriefly(schedule: AllowanceSchedule): string {
    const rule = allowanceRule(schedule.rrule, schedule.startDate);
    return `${rule ? rule.toText() : schedule.rrule}, from ${dayRange(schedule.startDate, schedule.startDate)}`;
}

/** A new version of the family's payday, with the members named moved to it from schedules of their own. */
async function setPayday(trx: Trx, actor: Actor, at: Date, request: Extract<FinanceRequest, { operation: 'allowance-payday' }>): Promise<AllowanceVersionResult> {
    mustBeParent(actor);
    const requestId = id(request.requestId, 'Request ID');
    const inherit = Array.isArray(request.inherit) ? Array.from(new Set(request.inherit.map((memberId) => id(memberId, 'Family member ID')))) : [];
    // One change to the payday at a time.
    await sql`LOCK TABLE allowance_paydays IN EXCLUSIVE MODE`.execute(trx);
    const done = await trx.selectFrom('allowance_paydays').select('version').where('request_id', '=', requestId).executeTakeFirst();
    if (done) return { version: done.version, repeated: true };

    const current = (await trx.selectFrom('allowance_paydays').select((select) => select.fn.max('version').as('version')).executeTakeFirst())?.version ?? 0;
    if (Number(request.basis) !== current) throw stale('The family payday has been changed since.');
    const schedule = scheduleOf(request.schedule);
    const version = current + 1;
    await trx
        .insertInto('allowance_paydays')
        .values({ id: randomUUID(), version, effective_from: schedule.startDate, rrule: schedule.rrule, start_date: schedule.startDate, payout_delay_days: schedule.delayDays, created_by: actor.memberId, created_at: at, request_id: requestId })
        .execute();

    const members = await lockMembers(trx, inherit);
    const moved: string[] = [];
    for (const memberId of inherit) {
        const member = members.get(memberId);
        if (!member) throw new FinanceError('Family member not found.', 404);
        const { terms } = await readAllowanceVersions(trx, memberId);
        const then = versionOn(terms, schedule.startDate);
        if (!then?.schedule) continue;
        const later = terms.find((version) => version.effectiveFrom > schedule.startDate);
        if (later) throw new FinanceError(`${possessive(member.name)} allowance changes on ${dayRange(later.effectiveFrom, later.effectiveFrom)}, after the payday starts. Change it from then instead.`, 409);
        const latest = Math.max(...terms.map((version) => version.version));
        await trx
            .insertInto('allowance_terms')
            .values({ id: randomUUID(), family_member_id: memberId, version: latest + 1, effective_from: schedule.startDate, amount: then.amount, unit: then.unit, rrule: null, start_date: null, payout_delay_days: null, created_by: actor.memberId, created_at: at, request_id: requestId })
            .execute();
        moved.push(memberId);
    }

    await recordHistory(trx, {
        occurredAt: at,
        domain: 'finance',
        actionType: 'allowance-payday-set',
        summary: `Set the family payday: ${describeScheduleBriefly(schedule)}`,
        source: 'manual',
        actorId: actor.memberId,
        affectedMemberIds: moved,
        metadata: { version, rrule: schedule.rrule, startDate: schedule.startDate, delayDays: schedule.delayDays, moved },
    });
    return { version, repeated: false };
}

/** A new version of a member's allowance terms, from a day. */
async function setTerms(trx: Trx, actor: Actor, at: Date, request: Extract<FinanceRequest, { operation: 'allowance-terms' }>): Promise<AllowanceVersionResult> {
    mustBeParent(actor);
    const requestId = id(request.requestId, 'Request ID');
    const memberId = id(request.memberId, 'Family member ID');
    const member = await lockMember(trx, memberId, 'Family member not found.');
    const done = await trx.selectFrom('allowance_terms').select(['version', 'family_member_id']).where('request_id', '=', requestId).executeTakeFirst();
    if (done) {
        if (done.family_member_id !== memberId) throw new FinanceError('That request was for someone else.', 409);
        return { version: done.version, repeated: true };
    }
    const { terms } = await readAllowanceVersions(trx, memberId);
    const current = terms.reduce((highest, version) => Math.max(highest, version.version), 0);
    if (Number(request.basis) !== current) throw stale(`${possessive(member.name)} allowance has been changed since.`);

    const effectiveFrom = day(request.effectiveFrom, 'The day it applies from');
    const amount = request.amount == null || Number(request.amount) === 0 ? null : Number(request.amount);
    if (amount !== null && (!Number.isFinite(amount) || amount < 0)) throw new FinanceError('A base allowance is an amount, 0 or more.');
    const unit = amount === null ? null : currencyCode(request.unit);
    const schedule = request.schedule ? scheduleOf(request.schedule) : null;
    if (schedule && schedule.startDate > effectiveFrom) throw new FinanceError('The schedule must cover the effective date.');
    const version = current + 1;
    await trx
        .insertInto('allowance_terms')
        .values({
            id: randomUUID(),
            family_member_id: memberId,
            version,
            effective_from: effectiveFrom,
            amount,
            unit,
            rrule: schedule?.rrule ?? null,
            start_date: schedule?.startDate ?? null,
            payout_delay_days: schedule?.delayDays ?? null,
            created_by: actor.memberId,
            created_at: at,
            request_id: requestId,
        })
        .execute();
    await recordHistory(trx, {
        occurredAt: at,
        domain: 'finance',
        actionType: 'allowance-terms-set',
        summary: `Set ${possessive(member.name)} allowance from ${dayRange(effectiveFrom, effectiveFrom)}: ${amount === null ? 'rewards only' : amountText(amount, unit!)}, ${schedule ? describeScheduleBriefly(schedule) : 'on the family payday'}`,
        source: 'manual',
        actorId: actor.memberId,
        affectedMemberIds: [memberId],
        metadata: { version, effectiveFrom, amount, unit, schedule },
    });
    return { version, repeated: false };
}

/** Records that a deposit already paid a fixed reward, so that no settlement pays it again. */
async function linkReward(trx: Trx, actor: Actor, at: Date, request: Extract<FinanceRequest, { operation: 'allowance-reward-link' }>): Promise<null> {
    mustBeParent(actor);
    const completionId = id(request.completionId, 'Completion ID');
    const transactionId = id(request.transactionId, 'Transaction ID');
    const completion = await trx.selectFrom('chore_completions').selectAll().where('id', '=', completionId).forUpdate().executeTakeFirst();
    if (!completion) throw new FinanceError('That job was not found.', 404);
    const memberId = completion.completed_by;
    const member = await lockMember(trx, memberId, 'Family member not found.');
    const envelopes = await lockEnvelopesOf(trx, memberId);
    const chores = await readChoresForSettlement(trx);
    const chore = chores.find((candidate) => candidate.id === completion.chore_id);
    const reward = chore && worthOf(termsOn(chore, completion.date_due)).reward;
    if (!chore || !reward) throw new FinanceError('That job has no fixed reward.', 409);
    if (!completion.completed_at) throw stale('That job is not done.');
    const claims = (await trx.selectFrom('chore_completions').selectAll().where('chore_id', '=', completion.chore_id).where('date_due', '=', completion.date_due).execute()).map((row) => ({
        id: row.id,
        choreId: row.chore_id,
        completedBy: row.completed_by,
        markedBy: row.marked_by,
        dateDue: row.date_due,
        completedAt: row.completed_at,
        notDone: row.not_done,
        allowanceAwarded: row.allowance_awarded,
    }));
    if (!upForGrabsClaims(claims, [chore]).completionIdsByWinnerId.has(completionId)) throw stale(`Someone else claimed that job first.`);
    const earlier = await trx.selectFrom('allowance_reward_payments').select('family_member_id').where('chore_id', '=', completion.chore_id).where('date_due', '=', completion.date_due).executeTakeFirst();
    if (earlier) throw stale('That reward has been paid already.');

    const { unit } = reward;
    const deposit = await trx.selectFrom('allowance_transactions').select(['id', 'envelope_id', 'transaction_type', 'amount', 'currency', 'distribution_key']).where('id', '=', transactionId).executeTakeFirst();
    if (!deposit || !envelopes.some((envelope) => envelope.id === deposit.envelope_id)) throw new FinanceError(`That deposit is not in one of ${possessive(member.name)} envelopes.`, 409);
    if (deposit.transaction_type !== 'deposit' || deposit.amount <= 0 || deposit.distribution_key) throw new FinanceError('Only a deposit made by hand can be said to have paid a reward.', 409);
    if (deposit.currency.trim().toUpperCase() !== unit) throw new FinanceError(`The reward is in ${unit}, and that deposit is not.`, 409);

    await trx
        .insertInto('allowance_reward_payments')
        .values({ chore_id: completion.chore_id, date_due: completion.date_due, family_member_id: memberId, completion_id: completionId, amount: reward.amount, unit, settlement_id: null, transaction_id: transactionId, created_by: actor.memberId, created_at: at })
        .execute();
    await recordHistory(trx, {
        occurredAt: at,
        domain: 'finance',
        actionType: 'allowance-reward-linked',
        summary: `Recorded ${possessive(member.name)} ${amountText(reward.amount, unit)} reward for ${chore.title || 'a job'} as already paid`,
        source: 'manual',
        actorId: actor.memberId,
        affectedMemberIds: [memberId],
        allowanceTransactionId: transactionId,
        metadata: { choreId: chore.id, dateDue: completion.date_due, completionId, amount: reward.amount, unit },
    });
    return null;
}

// ---- The one way in ----

function carryOut(trx: Trx, actor: Actor, at: Date, request: FinanceRequest): Promise<FinanceResult> {
    switch (request.operation) {
        case 'create-initial':
            return createInitial(trx, actor, at, request);
        case 'create-envelope':
            return createNamed(trx, actor, at, request);
        case 'deposit':
        case 'withdraw':
            return depositOrWithdraw(trx, actor, at, request);
        case 'withdraw-decide':
            return decideWithdrawal(trx, actor, at, request);
        case 'transfer':
        case 'transfer-person':
            return transfer(trx, actor, at, request);
        case 'archive':
            return archive(trx, actor, at, request);
        case 'allowance-settle':
            return settleAllowance(trx, actor, at, request);
        case 'allowance-reward-link':
            return linkReward(trx, actor, at, request);
        case 'allowance-payday':
            return setPayday(trx, actor, at, request);
        case 'allowance-terms':
            return setTerms(trx, actor, at, request);
        case 'reconcile':
            return reconcile(trx, actor, request);
        default:
            throw new FinanceError('Unknown finance operation.');
    }
}

/** What would be done twice if it were asked twice. The other requests know a repeat by themselves, or change nothing. */
const ONCE: ReadonlySet<string> = new Set(['create-envelope', 'deposit', 'withdraw', 'transfer', 'transfer-person', 'archive']);

/** What a request asks for, in whatever order its details came, apart from the id it was asked under. */
function fingerprintOf(request: FinanceRequest): string {
    const details = Object.entries(request)
        .filter(([name, value]) => name !== 'requestId' && value !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : 1));
    return createHash('sha256').update(JSON.stringify(details)).digest('hex');
}

/**
 * Carries a request out the first time it is asked, and answers a repeat as it answered then. The id is put on record
 * in the same transaction as the money, so either both are there or neither is, and of two that arrive together the
 * second waits here for the first.
 */
async function carryOutOnce(trx: Trx, actor: Actor, at: Date, request: FinanceRequest): Promise<FinanceResult> {
    if (!ONCE.has(request.operation)) return carryOut(trx, actor, at, request);
    const requestId = id((request as { requestId?: string }).requestId, 'Request ID');
    const fingerprint = fingerprintOf(request);
    const isFirst = await trx
        .insertInto('finance_requests')
        .values({ request_id: requestId, asked_by: actor.memberId, fingerprint, received_at: at })
        .onConflict((conflict) => conflict.column('request_id').doNothing())
        .returning('request_id')
        .executeTakeFirst();
    if (!isFirst) {
        const earlier = await trx.selectFrom('finance_requests').selectAll().where('request_id', '=', requestId).executeTakeFirstOrThrow();
        if (earlier.asked_by !== actor.memberId || earlier.fingerprint !== fingerprint) throw new FinanceError('That request was already used for a different change. Try again.', 409, 'request_reused');
        return earlier.result as FinanceResult;
    }
    const result = await carryOut(trx, actor, at, request);
    await trx.updateTable('finance_requests').set({ result: jsonb(result) }).where('request_id', '=', requestId).execute();
    return result;
}

/** Postgres stopped one of two transactions that were waiting on each other. Nothing was written; it can be run again. */
const stoppedToLetAnotherThrough = (error: unknown) =>
    typeof error === 'object' && error !== null && 'code' in error && ['40P01', '40001'].includes(String((error as { code: unknown }).code));

/**
 * Carries out one request to change money, wholly or not at all, as the person a session belongs to.
 * Throws `FinanceError` for anything the request or the person is not allowed.
 */
export async function executeFinanceRequest(db: AppDatabase, principal: Principal, request: FinanceRequest, now: Date = new Date()): Promise<FinanceResult> {
    if (!request || typeof request !== 'object' || typeof request.operation !== 'string') throw new FinanceError('Not a finance request.');
    const actor = actorOf(principal);
    if (await writesAreFrozen(db, principal.familyMemberId)) throw new FinanceError(WRITES_FROZEN_MESSAGE, 503);

    for (let attempt = 1; ; attempt += 1) {
        try {
            return await db.transaction().execute((trx) => carryOutOnce(trx, actor, now, request));
        } catch (error) {
            if (attempt >= 3 || !stoppedToLetAnotherThrough(error)) throw error;
        }
    }
}
