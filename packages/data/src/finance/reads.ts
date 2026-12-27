import { useMemo } from 'react';
import { currentDevice } from '../powersync/current';
import { useLiveRead } from '../powersync/live';
import type { ClientDatabase } from '../powersync/schema';
import { all, sqlFor, type Reader } from '../powersync/sql';
import type { QueryResult, ReadOptions } from '../query-result';
import { useSetting } from '../settings/hooks';
import { useUnitDefinitions } from '../units/hooks';
import { currencyChoices, isMoney, mainCurrencyOf, type CurrencyUse } from './currencies';
import type { Envelope, ExchangeRate, LedgerEntry, Withdrawal, WithdrawalOutcome } from './types';

// Money as a device reads it: from its own database, like everything else. Nothing here asks the server.

type EnvelopeRow = ClientDatabase['allowance_envelopes'];
type BalanceRow = Pick<ClientDatabase['envelope_balances'], 'envelope_id' | 'currency' | 'amount'>;
type EntryRow = ClientDatabase['allowance_transactions'];
type RateRow = ClientDatabase['exchange_rates'];

interface RawEnvelopes {
    envelopes: EnvelopeRow[];
    balances: BalanceRow[];
    defaults: Array<{ default_envelope_id: string | null }>;
}

const NO_ENVELOPES: Envelope[] = [];
const NO_ENTRIES: LedgerEntry[] = [];
const NO_RATES: ExchangeRate[] = [];

/** Envelopes in use, with what each holds, at one moment. One member's, or with no member given everyone's. */
export async function readEnvelopes(reader: Reader, memberId?: string | null): Promise<RawEnvelopes> {
    const inUse = sqlFor.selectFrom('allowance_envelopes').selectAll().where('archived_at', 'is', null);
    return {
        envelopes: await all<EnvelopeRow>(reader, (memberId ? inUse.where('family_member_id', '=', memberId) : inUse).orderBy('name').orderBy('id')),
        balances: await all<BalanceRow>(reader, sqlFor.selectFrom('envelope_balances').select(['envelope_id', 'currency', 'amount'])),
        defaults: await all(reader, sqlFor.selectFrom('family_members').select('default_envelope_id').where('default_envelope_id', 'is not', null)),
    };
}

export function toEnvelopes(raw: RawEnvelopes): Envelope[] {
    const defaults = new Set(raw.defaults.map((row) => row.default_envelope_id));
    const held = new Map<string, Record<string, number>>();
    for (const row of raw.balances) {
        if (!row.envelope_id || !row.currency || row.amount === null) continue;
        const balances = held.get(row.envelope_id) ?? {};
        balances[row.currency] = row.amount;
        held.set(row.envelope_id, balances);
    }
    return raw.envelopes.map((row) => ({
        id: row.id,
        familyMemberId: row.family_member_id,
        name: row.name ?? '',
        description: row.description,
        goalAmount: row.goal_amount,
        goalCurrency: row.goal_currency,
        balances: held.get(row.id) ?? {},
        isDefault: defaults.has(row.id),
    }));
}

/** Live. A member's envelopes that are in use, with what each holds. With no member, every member's. */
export function useEnvelopes(memberId?: string | null, options?: ReadOptions): QueryResult<Envelope[]> {
    return useLiveRead(currentDevice().db, ['allowance_envelopes', 'envelope_balances', 'family_members'], (reader) => readEnvelopes(reader, memberId), toEnvelopes, NO_ENVELOPES, [memberId ?? ''], options);
}

/** What an envelope is called and whose it is, for every envelope there has ever been: the ledger names archived ones too. */
export interface EnvelopeName {
    id: string;
    name: string;
    familyMemberId: string | null;
    isArchived: boolean;
}

const NO_NAMES: EnvelopeName[] = [];

/** Live. Every envelope, archived or not, by name and owner, for showing what a ledger entry was about. */
export function useEnvelopeNames(options?: ReadOptions): QueryResult<EnvelopeName[]> {
    return useLiveRead(
        currentDevice().db,
        ['allowance_envelopes'],
        (reader) => all(reader, sqlFor.selectFrom('allowance_envelopes').select(['id', 'name', 'family_member_id', 'archived_at']).orderBy('id')),
        (rows) => rows.map((row) => ({ id: row.id, name: row.name ?? '', familyMemberId: row.family_member_id, isArchived: row.archived_at !== null })),
        NO_NAMES,
        [],
        options
    );
}

export function toEntry(row: EntryRow): LedgerEntry {
    return {
        id: row.id,
        envelopeId: row.envelope_id ?? '',
        sourceEnvelopeId: row.source_envelope_id,
        destinationEnvelopeId: row.destination_envelope_id,
        type: row.transaction_type ?? '',
        amount: row.amount ?? 0,
        currency: row.currency ?? '',
        description: row.description ?? '',
        createdBy: row.created_by,
        createdAt: row.created_at ?? '',
    };
}

export interface LedgerFilter {
    /** Only what happened to these envelopes. Left out, everything. */
    envelopeIds?: readonly string[];
    /** The newest so many. Left out, all of them. */
    limit?: number;
}

/** The ledger, newest first. */
export async function readLedger(reader: Reader, filter: LedgerFilter = {}): Promise<EntryRow[]> {
    if (filter.envelopeIds && filter.envelopeIds.length === 0) return [];
    let query = sqlFor.selectFrom('allowance_transactions').selectAll().orderBy('created_at', 'desc').orderBy('id');
    if (filter.envelopeIds) query = query.where('envelope_id', 'in', [...filter.envelopeIds]);
    if (filter.limit) query = query.limit(filter.limit);
    return all<EntryRow>(reader, query);
}

/** Live. What has happened to some envelopes, or to all of them, newest first. */
export function useLedger(filter: LedgerFilter = {}, options?: ReadOptions): QueryResult<LedgerEntry[]> {
    const key = `${filter.envelopeIds ? [...filter.envelopeIds].sort().join(',') : '*'}|${filter.limit ?? ''}`;
    return useLiveRead(currentDevice().db, ['allowance_transactions'], (reader) => readLedger(reader, filter), (rows) => rows.map(toEntry), NO_ENTRIES, [key], options);
}

/**
 * What was held after each line of a ledger, in that line's currency: by one envelope, or by several together. `entries`
 * is the ledger of just those envelopes, newest first, and `balances` what they hold now, from which this counts back. So
 * the latest line always comes to what is shown to be there. Money moved from one of them to another changes nothing.
 */
export function balancesAfter(entries: readonly LedgerEntry[], envelopeIds: ReadonlySet<string>, balances: Readonly<Record<string, number>>): Map<string, number> {
    const held = new Map(Object.entries(balances).map(([currency, amount]) => [currency.toUpperCase(), amount]));
    const after = new Map<string, number>();
    for (const entry of entries) {
        if (!envelopeIds.has(entry.envelopeId)) continue;
        const currency = entry.currency.toUpperCase();
        const now = held.get(currency) ?? 0;
        after.set(entry.id, now);
        const staysAmongThem = entry.type.startsWith('transfer-') && envelopeIds.has(entry.sourceEnvelopeId ?? '') && envelopeIds.has(entry.destinationEnvelopeId ?? '');
        if (!staysAmongThem) held.set(currency, now - entry.amount);
    }
    return after;
}

interface WithdrawalRow {
    id: string;
    envelope_id: string;
    envelope_name: string | null;
    family_member_id: string;
    amount: number;
    currency: string;
    description: string | null;
    created_at: string;
    outcome: string | null;
    decided_by: string | null;
    decided_at: string | null;
    note: string | null;
}

/** Withdrawals that a parent has to agree to, or had to, of anyone who is still in the family, newest first. */
export const readWithdrawals = (reader: Reader): Promise<WithdrawalRow[]> =>
    all<WithdrawalRow>(
        reader,
        sqlFor
            .selectFrom('withdrawal_approvals as approval')
            .innerJoin('allowance_transactions as entry', 'entry.id', 'approval.id')
            .innerJoin('allowance_envelopes as envelope', 'envelope.id', 'entry.envelope_id')
            .where('envelope.family_member_id', 'is not', null)
            .select(['approval.id', 'entry.envelope_id', 'envelope.name as envelope_name', 'envelope.family_member_id', 'entry.amount', 'entry.currency', 'entry.description', 'entry.created_at', 'approval.outcome', 'approval.decided_by', 'approval.decided_at', 'approval.note'])
            .orderBy('entry.created_at', 'desc')
            .orderBy('approval.id')
    );

const toWithdrawal = (row: WithdrawalRow): Withdrawal => ({
    id: row.id,
    memberId: row.family_member_id,
    envelopeId: row.envelope_id,
    envelopeName: row.envelope_name ?? '',
    amount: Math.abs(row.amount),
    currency: row.currency,
    description: row.description ?? '',
    askedAt: row.created_at,
    outcome: row.outcome as WithdrawalOutcome | null,
    decidedBy: row.decided_by,
    decidedAt: row.decided_at,
    note: row.note,
});

const NO_WITHDRAWALS: Withdrawal[] = [];

/** Live. The withdrawals that kids have made, those still waiting for a parent among them, newest first. */
export function useWithdrawals(options?: ReadOptions): QueryResult<Withdrawal[]> {
    return useLiveRead(currentDevice().db, ['withdrawal_approvals', 'allowance_transactions', 'allowance_envelopes'], readWithdrawals, (rows) => rows.map(toWithdrawal), NO_WITHDRAWALS, [], options);
}

const NO_USES: CurrencyUse[] = [];

/** How often each currency has moved. A device holds the whole ledger, so everyone's device counts the same. */
export async function readCurrencyUses(reader: Reader): Promise<CurrencyUse[]> {
    const rows = await reader.getAll<{ currency: string; entries: number; latest: string | null }>(
        `SELECT upper(trim(currency)) AS currency, count(*) AS entries, max(created_at) AS latest
         FROM allowance_transactions WHERE amount <> 0 AND trim(coalesce(currency, '')) <> '' GROUP BY 1 ORDER BY 1`
    );
    return rows.map((row) => ({ currency: row.currency, entries: row.entries, latest: row.latest ?? '' }));
}

export interface Currencies {
    /** The currency every money form starts from. */
    main: string;
    /** Whether a parent chose it. If not, it is this device's best guess, and may change with the ledger. */
    isChosen: boolean;
    /** What a picker offers: the main currency, then every other currency and unit in use, by code. */
    choices: string[];
    /** Those of them that are money, for a goal or a total. */
    money: string[];
}

/** Live. The currencies this family uses, and which of them is the main one. */
export function useCurrencies(options?: ReadOptions): QueryResult<Currencies> {
    const chosen = useSetting('mainCurrency', options);
    const enabled = useSetting('enabledCurrencies', options);
    const units = useUnitDefinitions(options);
    const uses = useLiveRead(currentDevice().db, ['allowance_transactions'], readCurrencyUses, (rows) => rows, NO_USES, [], options);
    const data = useMemo(() => {
        const main = mainCurrencyOf({ chosen: chosen.data, uses: uses.data, units: units.data, locale: new Intl.NumberFormat().resolvedOptions().locale });
        const choices = currencyChoices({ main, enabled: enabled.data, units: units.data, held: uses.data.map((use) => use.currency) });
        return { main, isChosen: chosen.data !== null, choices, money: choices.filter((code) => isMoney(code, units.data)) };
    }, [chosen.data, enabled.data, uses.data, units.data]);
    return {
        data,
        isLoading: chosen.isLoading || enabled.isLoading || units.isLoading || uses.isLoading,
        error: chosen.error ?? enabled.error ?? units.error ?? uses.error,
    };
}

/** Live. The exchange rates last fetched. */
export function useExchangeRates(options?: ReadOptions): QueryResult<ExchangeRate[]> {
    return useLiveRead(
        currentDevice().db,
        ['exchange_rates'],
        (reader) => all<RateRow>(reader, sqlFor.selectFrom('exchange_rates').selectAll().orderBy('base_currency').orderBy('target_currency')),
        (rows) => rows.filter((row) => row.base_currency && row.target_currency && row.rate !== null).map((row) => ({ baseCurrency: row.base_currency!, targetCurrency: row.target_currency!, rate: row.rate!, fetchedAt: row.fetched_at ?? '' })),
        NO_RATES,
        [],
        options
    );
}
