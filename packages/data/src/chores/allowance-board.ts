import { readChores, toChores, toCompletion } from '../powersync/chores';
import { currentDevice } from '../powersync/current';
import { useLiveRead } from '../powersync/live';
import type { ClientDatabase } from '../powersync/schema';
import { all, flag, fromJson, sqlFor, type Reader } from '../powersync/sql';
import type { QueryResult, ReadOptions } from '../query-result';
import { allowancePeriodForDate, allowanceWindows, upForGrabsClaims } from './allowance';
import { addDays, dateToDay, dayToDate } from './family-day';
import {
    readSettlementLedgerKey,
    reviewPeriod,
    type PeriodReview,
    type RewardPayment,
    type Settlement,
    type SettlementItem,
    type UnitAmounts,
} from './settlement';
import type { Chore, ChoreCompletion, Day } from './types';

// What allowance distribution works from: each member's periods still to pay, and each period already settled
// whose work has changed since, with what it takes to work each of them out.
//
// A family's history grows every week, and most of it is settled and unchanged, so it is not all read. First the
// days that might need a look: work done that no settlement has seen, and work a settlement counted that no longer
// stands as it did. Then only the periods those days fall in, and each member's periods from their last payday on.

type CompletionRow = ClientDatabase['chore_completions'];
type SettlementRow = ClientDatabase['allowance_settlements'];
type ItemRow = ClientDatabase['allowance_settlement_items'];
type RewardRow = ClientDatabase['allowance_reward_payments'];

/** A member whose allowance is set up: how much, in what, and on which paydays. */
export interface AllowanceMember {
    id: string;
    allowanceAmount: number;
    unit: string;
    rrule: string;
    startDate: Day;
    delayDays: number;
}

/** A period on the board: one never settled, by the member's schedule, or one settled whose work has changed. */
export interface BoardPeriod {
    memberId: string;
    periodStart: Day;
    periodEnd: Day;
    /** Never settled: the first day it can be paid, and whether it can be now. A settled period can be put right any day. */
    payableOn: Day | null;
    state: 'running' | 'waiting' | 'due';
}

export interface AllowanceBoard {
    chores: readonly Chore[];
    /** Everyone's completions due on the days of the periods below. */
    completions: readonly ChoreCompletion[];
    /** Every settlement of every period, each revision. */
    settlements: readonly Settlement[];
    /** What the latest settlement of each period counted, for the days of the periods below. */
    items: readonly SettlementItem[];
    rewardPayments: readonly RewardPayment[];
    /** What the ledger paid for periods settled before settlements were kept, by member, period and unit. */
    ledgerPaid: ReadonlyArray<{ memberId: string; periodStart: Day; periodEnd: Day; unit: string; amount: number }>;
    periods: readonly BoardPeriod[];
}

interface RawAllowanceBoard {
    chores: Awaited<ReturnType<typeof readChores>>;
    completions: CompletionRow[];
    settlements: SettlementRow[];
    items: ItemRow[];
    rewards: RewardRow[];
    ledger: Array<{ distribution_key: string | null; amount: number | null; currency: string | null }>;
    periods: BoardPeriod[];
}

const isDoneRow = (row: { completed_at: string | null; not_done: number | null }) => Boolean(row.completed_at) && row.not_done !== 1;

export function toSettlementRow(row: SettlementRow): Settlement {
    const amounts = (text: string | null): UnitAmounts | null => {
        const value = fromJson(text);
        return value && typeof value === 'object' && !Array.isArray(value) ? (value as UnitAmounts) : null;
    };
    return {
        id: row.id,
        familyMemberId: row.family_member_id ?? '',
        periodStart: row.period_start ?? '',
        periodEnd: row.period_end ?? '',
        revision: row.revision ?? 0,
        outcome: row.outcome === 'skipped' || row.outcome === 'legacy' ? row.outcome : 'paid',
        unit: row.unit ?? '',
        allowanceAmount: row.allowance_amount,
        totalWeight: row.total_weight,
        completedWeight: row.completed_weight,
        entitlement: amounts(row.entitlement),
        paid: amounts(row.paid) ?? {},
        edited: flag(row.edited),
        createdBy: row.created_by,
        createdAt: row.created_at ?? '',
    };
}

const toItem = (row: ItemRow): SettlementItem => ({
    settlementId: row.settlement_id ?? '',
    completionId: row.completion_id ?? '',
    choreId: row.chore_id ?? '',
    dateDue: row.date_due ?? '',
    done: flag(row.done),
    weight: row.weight ?? 0,
    rewardAmount: row.reward_amount,
    rewardUnit: row.reward_unit,
    rewardPaid: flag(row.reward_paid),
});

const toReward = (row: RewardRow): RewardPayment => ({
    choreId: row.chore_id ?? '',
    dateDue: row.date_due ?? '',
    familyMemberId: row.family_member_id ?? '',
    completionId: row.completion_id ?? '',
    amount: row.amount ?? 0,
    unit: row.unit ?? '',
    settlementId: row.settlement_id,
    transactionId: row.transaction_id,
});

/** The latest revision of each period, by member and first day. */
function latestOf(settlements: readonly Settlement[]): Map<string, Settlement> {
    const latest = new Map<string, Settlement>();
    for (const settlement of settlements) {
        const key = `${settlement.familyMemberId}:${settlement.periodStart}`;
        const known = latest.get(key);
        if (!known || known.revision < settlement.revision) latest.set(key, settlement);
    }
    return latest;
}

export async function readAllowanceBoard(reader: Reader, asOf: Day): Promise<RawAllowanceBoard> {
    const chores = await readChores(reader);
    const choreList = toChores(chores);
    const members: AllowanceMember[] = (
        await all(
            reader,
            sqlFor
                .selectFrom('family_members')
                .select(['id', 'allowance_amount', 'allowance_currency', 'allowance_rrule', 'allowance_start_date', 'allowance_payout_delay_days'])
                .where('allowance_rrule', 'is not', null)
                .where('allowance_start_date', 'is not', null)
                .where('allowance_currency', 'is not', null)
        )
    ).map((row) => ({
        id: row.id,
        allowanceAmount: row.allowance_amount ?? 0,
        unit: (row.allowance_currency ?? '').trim().toUpperCase(),
        rrule: row.allowance_rrule ?? '',
        startDate: (row.allowance_start_date ?? '').slice(0, 10),
        delayDays: row.allowance_payout_delay_days ?? 0,
    }));
    const settlementRows = await all(reader, sqlFor.selectFrom('allowance_settlements').selectAll().orderBy('family_member_id').orderBy('period_start').orderBy('revision'));
    const settlements = settlementRows.map(toSettlementRow);
    const latest = latestOf(settlements);

    // 1. The days that might need a look.
    const changedDays = new Set<Day>();

    // Claims on a chore up for grabs that someone else also claimed: who won is decided among them all.
    const contested = (
        await all(
            reader,
            sqlFor
                .selectFrom('chore_completions as c')
                .innerJoin('chores as chore', 'chore.id', 'c.chore_id')
                .selectAll('c')
                .where('chore.is_up_for_grabs', '=', 1)
                .where('c.completed_at', 'is not', null)
                .where((eb) => eb.or([eb('c.not_done', 'is', null), eb('c.not_done', '<>', 1)]))
                .where((eb) =>
                    eb.exists(
                        eb
                            .selectFrom('chore_completions as other')
                            .select('other.id')
                            .whereRef('other.chore_id', '=', 'c.chore_id')
                            .whereRef('other.date_due', '=', 'c.date_due')
                            .whereRef('other.id', '<>', 'c.id')
                            .where('other.completed_at', 'is not', null)
                            .where((inner) => inner.or([inner('other.not_done', 'is', null), inner('other.not_done', '<>', 1)]))
                    )
                )
        )
    ).map(toCompletion);
    const beaten = upForGrabsClaims(contested, choreList).supersededCompletionIds;

    // Work done that no settlement has seen, unless it is a claim someone else won.
    const unseen = await all(
        reader,
        sqlFor
            .selectFrom('chore_completions')
            .select(['id', 'date_due'])
            .where((eb) => eb.or([eb('allowance_awarded', 'is', null), eb('allowance_awarded', '=', 0)]))
            .where('completed_at', 'is not', null)
            .where((eb) => eb.or([eb('not_done', 'is', null), eb('not_done', '<>', 1)]))
    );
    for (const row of unseen) if (row.date_due && !beaten.has(row.id)) changedDays.add(row.date_due);

    // Work the latest settlement of its period counted that no longer stands as it did: undone, gone, someone
    // else's, done since, or its fixed reward no longer someone else's.
    const drifted = await all(
        reader,
        sqlFor
            .selectFrom('allowance_settlement_items as item')
            .innerJoin('allowance_settlements as settlement', 'settlement.id', 'item.settlement_id')
            .leftJoin('chore_completions as c', 'c.id', 'item.completion_id')
            .select(['item.completion_id', 'item.date_due', 'item.done'])
            .where((eb) =>
                eb(
                    'settlement.revision',
                    '=',
                    eb
                        .selectFrom('allowance_settlements as later')
                        .select((select) => select.fn.max('later.revision').as('revision'))
                        .whereRef('later.family_member_id', '=', 'settlement.family_member_id')
                        .whereRef('later.period_start', '=', 'settlement.period_start')
                )
            )
            .where((eb) =>
                eb.or([
                    eb.and([
                        eb('item.done', '=', 1),
                        eb.or([eb('c.id', 'is', null), eb('c.completed_at', 'is', null), eb('c.not_done', '=', 1), eb('c.completed_by', '<>', eb.ref('settlement.family_member_id'))]),
                    ]),
                    eb.and([
                        eb('item.done', '=', 0),
                        eb('c.completed_at', 'is not', null),
                        eb.or([eb('c.not_done', 'is', null), eb('c.not_done', '<>', 1)]),
                        eb('c.completed_by', '=', eb.ref('settlement.family_member_id')),
                    ]),
                    eb.and([
                        eb('item.done', '=', 1),
                        eb('item.reward_amount', 'is not', null),
                        eb.or([eb('item.reward_paid', 'is', null), eb('item.reward_paid', '=', 0)]),
                        eb.not(
                            eb.exists(
                                eb
                                    .selectFrom('allowance_reward_payments as payment')
                                    .select('payment.chore_id')
                                    .whereRef('payment.chore_id', '=', 'item.chore_id')
                                    .whereRef('payment.date_due', '=', 'item.date_due')
                            )
                        ),
                    ]),
                    // A counted claim that someone else's earlier claim now beats.
                    eb.and([eb('item.done', '=', 1), eb('item.completion_id', 'in', contested.length > 0 ? contested.map((completion) => completion.id) : [''])]),
                ])
            )
    );
    for (const row of drifted) {
        if (!row.date_due || !row.completion_id) continue;
        // Done since, but a claim someone else won: nothing to pay. Counted, and still the winning claim: unchanged.
        if (row.done === 0 && beaten.has(row.completion_id)) continue;
        if (row.done === 1 && contested.some((completion) => completion.id === row.completion_id) && !beaten.has(row.completion_id)) {
            const completion = contested.find((candidate) => candidate.id === row.completion_id);
            if (completion && isDoneRow({ completed_at: completion.completedAt, not_done: completion.notDone ? 1 : 0 })) continue;
        }
        changedDays.add(row.date_due);
    }

    // The last day each member's work was paid for before settlements were kept.
    const lastAwarded = await all(
        reader,
        sqlFor
            .selectFrom('chore_completions')
            .select((select) => ['completed_by', select.fn.max('date_due').as('last_paid')])
            .where('allowance_awarded', '=', 1)
            .groupBy('completed_by')
    );

    // 2. The periods those days fall in, and each member's periods from their last payday on.
    const periods: BoardPeriod[] = [];
    const days = Array.from(changedDays).sort();
    for (const member of members) {
        const mine = Array.from(latest.values()).filter((settlement) => settlement.familyMemberId === member.id);
        for (const settlement of mine) {
            if (days.some((day) => day >= settlement.periodStart && day <= settlement.periodEnd)) {
                periods.push({ memberId: member.id, periodStart: settlement.periodStart, periodEnd: settlement.periodEnd, payableOn: null, state: 'due' });
            }
        }

        // From the period after the last one paid, or the first with work no settlement has seen.
        const lastSettled = mine.reduce<Day | null>((last, settlement) => (!last || settlement.periodEnd > last ? settlement.periodEnd : last), null);
        const awarded = lastAwarded.find((row) => row.completed_by === member.id)?.last_paid ?? null;
        let resumeFrom: Day = member.startDate;
        if (lastSettled) resumeFrom = addDays(lastSettled, 1);
        if (awarded && (!lastSettled || awarded > lastSettled)) {
            const paidThrough = allowancePeriodForDate(dayToDate(awarded), member.rrule, member.startDate);
            if (paidThrough) resumeFrom = addDays(dateToDay(paidThrough.endDate), 1);
        }
        const from = days[0] && days[0] < resumeFrom ? days[0] : resumeFrom;
        for (const window of allowanceWindows(member.rrule, member.startDate, member.delayDays, dayToDate(from), asOf)) {
            const start = dateToDay(window.startDate);
            const end = dateToDay(window.endDate);
            // A period settled already, whole or in part, is reviewed as it was settled.
            if (mine.some((settlement) => settlement.periodStart <= end && settlement.periodEnd >= start)) continue;
            if (end < resumeFrom && !days.some((day) => day >= start && day <= end)) continue;
            periods.push({ memberId: member.id, periodStart: start, periodEnd: end, payableOn: window.payableOn, state: window.state });
        }
    }

    // 3. Everything those periods are worked out from.
    const ranges = mergeRanges(periods.map((period) => [period.periodStart, period.periodEnd] as const));
    const inRanges = <Column extends string>(column: Column) => (eb: any) =>
        eb.or(ranges.map(([start, end]) => eb.and([eb(column, '>=', start), eb(column, '<=', end)])));
    const completions = ranges.length === 0 ? [] : await all(reader, sqlFor.selectFrom('chore_completions').selectAll().where(inRanges('date_due')).orderBy('date_due').orderBy('id'));
    const items =
        ranges.length === 0
            ? []
            : await all(
                  reader,
                  sqlFor
                      .selectFrom('allowance_settlement_items as item')
                      .innerJoin('allowance_settlements as settlement', 'settlement.id', 'item.settlement_id')
                      .selectAll('item')
                      .where(inRanges('item.date_due'))
                      .where((eb) =>
                          eb(
                              'settlement.revision',
                              '=',
                              eb
                                  .selectFrom('allowance_settlements as later')
                                  .select((select) => select.fn.max('later.revision').as('revision'))
                                  .whereRef('later.family_member_id', '=', 'settlement.family_member_id')
                                  .whereRef('later.period_start', '=', 'settlement.period_start')
                          )
                      )
              );
    const rewards = ranges.length === 0 ? [] : await all(reader, sqlFor.selectFrom('allowance_reward_payments').selectAll().where(inRanges('date_due')));
    const ledger = await all(
        reader,
        sqlFor.selectFrom('allowance_transactions').select(['distribution_key', 'amount', 'currency']).where('distribution_key', 'like', 'allowance:%')
    );

    return { chores, completions, settlements: settlementRows, items, rewards, ledger, periods };
}

/** Day ranges joined where they overlap or touch, in order. */
function mergeRanges(ranges: ReadonlyArray<readonly [Day, Day]>): Array<[Day, Day]> {
    const sorted = [...ranges].sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
    const merged: Array<[Day, Day]> = [];
    for (const [start, end] of sorted) {
        const last = merged[merged.length - 1];
        if (last && start <= addDays(last[1], 1)) {
            if (end > last[1]) last[1] = end;
        } else {
            merged.push([start, end]);
        }
    }
    return merged;
}

export function toAllowanceBoard(raw: RawAllowanceBoard): AllowanceBoard {
    const ledgerPaid: Array<{ memberId: string; periodStart: Day; periodEnd: Day; unit: string; amount: number }> = [];
    for (const row of raw.ledger) {
        const key = row.distribution_key ? readSettlementLedgerKey(row.distribution_key) : null;
        if (!key || key.revision !== 0 || typeof row.amount !== 'number') continue;
        ledgerPaid.push({ memberId: key.memberId, periodStart: key.periodStart, periodEnd: key.periodEnd, unit: (row.currency ?? key.unit).trim().toUpperCase(), amount: row.amount });
    }
    return {
        chores: toChores(raw.chores),
        completions: raw.completions.map(toCompletion),
        settlements: raw.settlements.map(toSettlementRow),
        items: raw.items.map(toItem),
        rewardPayments: raw.rewards.map(toReward),
        ledgerPaid,
        periods: raw.periods,
    };
}

const EMPTY: AllowanceBoard = { chores: [], completions: [], settlements: [], items: [], rewardPayments: [], ledgerPaid: [], periods: [] };

/** The tables the board is read from: a change to any of them reads it again. */
export const ALLOWANCE_BOARD_TABLES = [
    'chores',
    'chore_assignees',
    'chore_completions',
    'family_members',
    'allowance_settlements',
    'allowance_settlement_items',
    'allowance_reward_payments',
    'allowance_transactions',
] as const;

/** Live. Each member's periods to pay or put right, as of a family day, and what they are worked out from. */
export function useAllowanceBoard(asOf: Day, options?: ReadOptions): QueryResult<AllowanceBoard> {
    return useLiveRead(currentDevice().db, ALLOWANCE_BOARD_TABLES, (reader) => readAllowanceBoard(reader, asOf), toAllowanceBoard, EMPTY, [asOf], options);
}

/** A period on the board as it stands: what is owed, and when it can be paid. */
export interface BoardReview extends PeriodReview {
    memberId: string;
    payableOn: Day | null;
    state: BoardPeriod['state'];
}

/**
 * A member's periods worked out: those never settled, by their schedule, and those settled whose work has changed.
 * A settled period whose work is as it was is left out, and so is one never settled with nothing done in it, unless
 * it has not ended or cannot be paid yet.
 */
export function reviewAllowance(member: { id: string; allowanceAmount: number; unit: string }, board: AllowanceBoard, precision: (unit: string) => number): BoardReview[] {
    const latest = latestOf(board.settlements);
    const reviews: BoardReview[] = [];
    for (const period of board.periods) {
        if (period.memberId !== member.id) continue;
        const settled = board.settlements.filter((settlement) => settlement.familyMemberId === member.id && settlement.periodStart === period.periodStart);
        const last = latest.get(`${member.id}:${period.periodStart}`);
        // What the member's settlements of other periods counted, among this one's days.
        const otherPeriods = new Set(
            Array.from(latest.values())
                .filter((settlement) => settlement.familyMemberId === member.id && settlement.periodStart !== period.periodStart)
                .map((settlement) => settlement.id)
        );
        const coveredElsewhere = new Set(
            board.items.filter((item) => otherPeriods.has(item.settlementId) && item.dateDue >= period.periodStart && item.dateDue <= period.periodEnd).map((item) => item.completionId)
        );
        const legacyPaid: UnitAmounts = {};
        for (const row of board.ledgerPaid) {
            if (row.memberId !== member.id || row.periodStart !== period.periodStart || row.periodEnd !== period.periodEnd) continue;
            legacyPaid[row.unit] = (legacyPaid[row.unit] ?? 0) + row.amount;
        }
        const review = reviewPeriod(
            member,
            {
                periodStart: period.periodStart,
                periodEnd: period.periodEnd,
                chores: board.chores,
                completions: board.completions,
                settlements: settled,
                items: last ? board.items.filter((item) => item.settlementId === last.id) : [],
                coveredElsewhere,
                rewardPayments: board.rewardPayments,
                legacyPaid,
            },
            precision
        );
        if (review.kind === 'settled') continue;
        const hasWork = review.covered.some((item) => item.done) || Object.keys(review.due).length > 0;
        if (review.kind === 'new' && period.state === 'due' && !hasWork) continue;
        reviews.push({ ...review, memberId: member.id, payableOn: period.payableOn, state: period.state });
    }
    return reviews.sort((left, right) => (left.periodStart < right.periodStart ? -1 : left.periodStart > right.periodStart ? 1 : 0));
}
