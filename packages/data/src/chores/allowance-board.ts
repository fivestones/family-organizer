import { readChores, toChores, toCompletion } from '../powersync/chores';
import { currentDevice } from '../powersync/current';
import { useLiveRead } from '../powersync/live';
import type { ClientDatabase } from '../powersync/schema';
import { all, flag, fromJson, sqlFor, type Reader } from '../powersync/sql';
import type { QueryResult, ReadOptions } from '../query-result';
import { upForGrabsClaims } from './allowance';
import { addDays, dayToDate } from './family-day';
import type { SettledPeriod } from './edits';
import { basePartsOf, memberPeriods, versionOn, type AllowanceSchedule, type AllowanceTerms, type Payday } from './payday';
import {
    baseOf,
    fractionOf,
    latestTermsIn,
    readSettlementLedgerKey,
    reviewPeriod,
    type BasePart,
    type PeriodReview,
    type RewardPayment,
    type Settlement,
    type SettlementItem,
    type UnitAmounts,
} from './settlement';
import { dayKey, occurrencesBetween } from './occurrences';
import { peopleOn } from './schedule';
import type { Chore, ChoreCompletion, Day } from './types';
import { stretchesOf, termsOn, worthOf } from './versions';

// What allowance distribution works from: each member's periods still to pay, and each period already settled
// whose work has changed since, with what it takes to work each of them out.
//
// A family's history grows every week, and most of it is settled and unchanged, so it is not all read. First the
// days that might need a look: work done that no settlement has seen, and work a settlement counted that no longer
// stands as it did, or no longer counts for what it did. Then only the periods those days fall in, the settled ones
// whose chores now give someone more or less to do, and each member's periods from their last payday on.

type CompletionRow = ClientDatabase['chore_completions'];
type SettlementRow = ClientDatabase['allowance_settlements'];
type ItemRow = ClientDatabase['allowance_settlement_items'];
type RewardRow = ClientDatabase['allowance_reward_payments'];
type PaydayRow = ClientDatabase['allowance_paydays'];
type TermsRow = ClientDatabase['allowance_terms'];

/** A period on the board: one never settled, by the member's schedule, or one settled whose work has changed. */
export interface BoardPeriod {
    memberId: string;
    periodStart: Day;
    periodEnd: Day;
    /** Never settled: the first day it can be paid, and whether it can be now. A settled period can be put right any day. */
    payableOn: Day | null;
    state: 'running' | 'waiting' | 'due';
    /** Its days by the member's terms for them now, and how much of a whole cycle it is: as it was settled, once it was. */
    baseParts: BasePart[];
    fraction: number;
    /** Never settled: the schedule it is a period of. */
    schedule: AllowanceSchedule | null;
    /** Never settled: why a parent must look before it is paid, when they must. See `ScheduledPeriod`. */
    scheduleReview: 'partial' | 'clipped' | null;
}

export interface AllowanceBoard {
    /** Every version of the family's payday, and of each member's terms. */
    paydays: readonly Payday[];
    terms: readonly AllowanceTerms[];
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
    unscheduled: Array<{ memberId: string; day: Day; choreId: string; amount: number; unit: string }>;
}

interface RawAllowanceBoard {
    paydays: PaydayRow[];
    terms: TermsRow[];
    chores: Awaited<ReturnType<typeof readChores>>;
    completions: CompletionRow[];
    settlements: SettlementRow[];
    items: ItemRow[];
    rewards: RewardRow[];
    ledger: Array<{ distribution_key: string | null; amount: number | null; currency: string | null }>;
    periods: BoardPeriod[];
    unscheduled: AllowanceBoard['unscheduled'];
}

const isDoneRow = (row: { completed_at: string | null; not_done: number | null }) => Boolean(row.completed_at) && row.not_done !== 1;

export const toPaydayRow = (row: PaydayRow): Payday => ({
    id: row.id,
    version: row.version ?? 0,
    effectiveFrom: row.effective_from ?? '',
    rrule: row.rrule ?? '',
    startDate: row.start_date ?? '',
    delayDays: row.payout_delay_days ?? 0,
    createdAt: row.created_at ?? '',
    createdBy: row.created_by,
});

export const toTermsRow = (row: TermsRow): AllowanceTerms => ({
    id: row.id,
    memberId: row.family_member_id ?? '',
    version: row.version ?? 0,
    effectiveFrom: row.effective_from ?? '',
    amount: row.amount,
    unit: row.unit ? row.unit.trim().toUpperCase() : null,
    schedule: row.rrule && row.start_date ? { rrule: row.rrule, startDate: row.start_date, delayDays: row.payout_delay_days ?? 0 } : null,
    createdAt: row.created_at ?? '',
    createdBy: row.created_by,
});

export function toSettlementRow(row: SettlementRow): Settlement {
    const amounts = (text: string | null): UnitAmounts | null => {
        const value = fromJson(text);
        return value && typeof value === 'object' && !Array.isArray(value) ? (value as UnitAmounts) : null;
    };
    const parts = fromJson(row.base_parts);
    return {
        id: row.id,
        familyMemberId: row.family_member_id ?? '',
        periodStart: row.period_start ?? '',
        periodEnd: row.period_end ?? '',
        revision: row.revision ?? 0,
        outcome: row.outcome === 'skipped' || row.outcome === 'legacy' ? row.outcome : 'paid',
        unit: row.unit ? row.unit.trim().toUpperCase() : null,
        baseParts: Array.isArray(parts) ? (parts as BasePart[]) : null,
        assignedWeights: amounts(row.assigned_weights),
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

/** The settled periods for which a chore now gives the member more or less to do than was recorded, by settlement. */
function reassignedSince(chores: readonly Chore[], settlements: readonly Settlement[]): Set<string> {
    const recorded = settlements.filter((settlement) => settlement.assignedWeights);
    const changed = new Set<string>();
    if (recorded.length === 0) return changed;
    const periodsOf = new Map<string, Settlement[]>();
    for (const settlement of recorded) periodsOf.set(settlement.familyMemberId, [...(periodsOf.get(settlement.familyMemberId) ?? []), settlement]);
    const first = recorded.reduce((day, { periodStart }) => (periodStart < day ? periodStart : day), recorded[0]!.periodStart);
    const last = recorded.reduce((day, { periodEnd }) => (periodEnd > day ? periodEnd : day), recorded[0]!.periodEnd);
    for (const chore of chores) {
        // Each chore's days are gone through once for everyone, not once for each person and period.
        const weights = new Map<string, number>();
        for (const date of occurrencesBetween(chore, dayToDate(first), dayToDate(last))) {
            const day = dayKey(date);
            const terms = termsOn(chore, day);
            if (terms.isUpForGrabs || !terms.weight) continue;
            for (const person of peopleOn(chore, date)) {
                const period = periodsOf.get(person)?.find(({ periodStart, periodEnd }) => periodStart <= day && day <= periodEnd);
                if (period) weights.set(period.id, (weights.get(period.id) ?? 0) + terms.weight);
            }
        }
        for (const settlement of recorded) if ((settlement.assignedWeights![chore.id] ?? 0) !== (weights.get(settlement.id) ?? 0)) changed.add(settlement.id);
    }
    return changed;
}

/** The days on which work a settlement counted would now count for something else. */
async function reworthedDays(reader: Reader, chores: readonly Chore[]): Promise<Day[]> {
    // The worths each chore was settled at, and the days each was given for. Only a chore with one that no longer
    // holds on all of those days has its work looked through.
    const settledAt = await all(
        reader,
        sqlFor
            .selectFrom('allowance_settlement_items as item')
            .select((select) => ['item.chore_id', 'item.weight', 'item.reward_amount', 'item.reward_unit', select.fn.min('item.date_due').as('first'), select.fn.max('item.date_due').as('last')])
            .groupBy(['item.chore_id', 'item.weight', 'item.reward_amount', 'item.reward_unit'])
    );
    const byId = new Map(chores.map((chore) => [chore.id, chore]));
    type Counted = { weight: number | null; reward_amount: number | null; reward_unit: string | null };
    const holds = (terms: Parameters<typeof worthOf>[0], item: Counted) => {
        const now = worthOf(terms);
        return now.weight === (item.weight ?? 0) && (now.reward?.amount ?? null) === item.reward_amount && (now.reward?.unit ?? null) === (item.reward_unit?.trim().toUpperCase() ?? null);
    };
    const changed = new Set<string>();
    for (const row of settledAt) {
        const chore = byId.get(row.chore_id ?? '');
        if (!chore || !row.first || !row.last) continue;
        const during = stretchesOf(chore.versions).filter((stretch, index) => (index === 0 || stretch.from <= row.last!) && (!stretch.until || stretch.until > row.first!));
        if (during.some((stretch) => !holds(stretch.terms, row))) changed.add(chore.id);
    }
    if (changed.size === 0) return [];
    const items = await all(
        reader,
        sqlFor
            .selectFrom('allowance_settlement_items as item')
            .innerJoin('allowance_settlements as settlement', 'settlement.id', 'item.settlement_id')
            .select(['item.chore_id', 'item.date_due', 'item.weight', 'item.reward_amount', 'item.reward_unit'])
            .where('item.chore_id', 'in', Array.from(changed))
            .where('settlement.assigned_weights', 'is not', null)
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
    return Array.from(new Set(items.filter((item) => item.date_due && !holds(termsOn(byId.get(item.chore_id!)!, item.date_due), item)).map((item) => item.date_due!)));
}

export async function readAllowanceBoard(reader: Reader, asOf: Day): Promise<RawAllowanceBoard> {
    const chores = await readChores(reader);
    const choreList = toChores(chores);
    const members = await all(reader, sqlFor.selectFrom('family_members').select('id').orderBy('sort_order').orderBy('id'));
    const paydayRows = await all(reader, sqlFor.selectFrom('allowance_paydays').selectAll().orderBy('version'));
    const termsRows = await all(reader, sqlFor.selectFrom('allowance_terms').selectAll().orderBy('family_member_id').orderBy('version'));
    const versions = { paydays: paydayRows.map(toPaydayRow), terms: termsRows.map(toTermsRow) };
    const settlementRows = await all(
        reader,
        sqlFor.selectFrom('allowance_settlements').selectAll().orderBy('family_member_id').orderBy('period_start').orderBy('revision')
    );
    const settlements = settlementRows.map(toSettlementRow);
    const latest = latestOf(settlements);

    // 1. The days that might need a look.
    const changedDays = new Set<Day>();

    // Claims on a chore up for grabs that someone else also claimed: who won is decided among them all.
    const claimable = choreList.filter((chore) => stretchesOf(chore.versions).some((stretch) => stretch.terms.isUpForGrabs)).map((chore) => chore.id);
    const contested = (
        await all(
            reader,
            sqlFor
                .selectFrom('chore_completions as c')
                .selectAll('c')
                .where('c.chore_id', 'in', claimable.length > 0 ? claimable : [''])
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
            .select(['id', 'date_due', 'completed_by', 'chore_id'])
            .where((eb) => eb.or([eb('allowance_awarded', 'is', null), eb('allowance_awarded', '=', 0)]))
            .where('completed_at', 'is not', null)
            .where((eb) => eb.or([eb('not_done', 'is', null), eb('not_done', '<>', 1)]))
    );
    for (const row of unseen) if (row.date_due && !beaten.has(row.id)) changedDays.add(row.date_due);

    // Work the latest settlement of its period counted that no longer stands as it did: undone, gone, someone
    // else's, done since, or its fixed reward no longer someone else's. A removed chore's work stays as it was paid.
    const drifted = await all(
        reader,
        sqlFor
            .selectFrom('allowance_settlement_items as item')
            .innerJoin('allowance_settlements as settlement', 'settlement.id', 'item.settlement_id')
            .innerJoin('chores as chore', 'chore.id', 'item.chore_id')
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
                        eb.or([
                            eb('c.id', 'is', null),
                            eb('c.completed_at', 'is', null),
                            eb('c.not_done', '=', 1),
                            eb('c.completed_by', '<>', eb.ref('settlement.family_member_id')),
                        ]),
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
                    eb.and([
                        eb('item.done', '=', 1),
                        eb('item.completion_id', 'in', contested.length > 0 ? contested.map((completion) => completion.id) : ['']),
                    ]),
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

    for (const day of await reworthedDays(reader, choreList)) changedDays.add(day);
    const reassigned = reassignedSince(choreList, Array.from(latest.values()));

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
        const terms = versions.terms.filter((version) => version.memberId === member.id);
        const mine = Array.from(latest.values()).filter((settlement) => settlement.familyMemberId === member.id);
        for (const settlement of mine) {
            if (
                reassigned.has(settlement.id) ||
                (versionOn(terms, settlement.periodEnd)?.id ?? null) !== latestTermsIn(settlement.baseParts) ||
                days.some((day) => day >= settlement.periodStart && day <= settlement.periodEnd)
            ) {
                const fraction = fractionOf(settlement.baseParts ?? []);
                periods.push({
                    memberId: member.id,
                    periodStart: settlement.periodStart,
                    periodEnd: settlement.periodEnd,
                    payableOn: null,
                    state: 'due',
                    baseParts: basePartsOf(terms, settlement.periodStart, settlement.periodEnd, fraction),
                    fraction,
                    schedule: null,
                    scheduleReview: null,
                });
            }
        }

        // From the period after the last one paid, or the first with work no settlement has seen.
        const lastSettled = mine.reduce<Day | null>((last, settlement) => (!last || settlement.periodEnd > last ? settlement.periodEnd : last), null);
        const awarded = lastAwarded.find((row) => row.completed_by === member.id)?.last_paid ?? null;
        let resumeFrom: Day = lastSettled ? addDays(lastSettled, 1) : '0001-01-01';
        if (awarded && (!lastSettled || awarded > lastSettled)) {
            const paidThrough = memberPeriods(member.id, versions, [], awarded, awarded)[0];
            if (paidThrough) resumeFrom = addDays(paidThrough.periodEnd, 1);
        }
        const from = days[0] && days[0] < resumeFrom ? days[0] : resumeFrom;
        const scheduled = memberPeriods(member.id, versions, mine, from, asOf);
        // Include only future periods with a real checkoff. Never advance the eligibility clock to show them.
        for (const row of unseen) {
            const day = row.date_due;
            if (!day || day <= asOf || row.completed_by !== member.id || beaten.has(row.id)) continue;
            if (scheduled.some(p => p.periodStart <= day && p.periodEnd >= day)) continue;
            const future = memberPeriods(member.id, versions, mine, day, day).find(p => p.periodStart <= day && p.periodEnd >= day);
            if (future) scheduled.push({...future,state:'running'});
        }
        for (const period of scheduled) {
            if (period.periodEnd < resumeFrom && !days.some((day) => day >= period.periodStart && day <= period.periodEnd)) continue;
            periods.push({
                memberId: member.id,
                periodStart: period.periodStart,
                periodEnd: period.periodEnd,
                payableOn: period.payableOn,
                state: period.state,
                baseParts: period.baseParts,
                fraction: period.fraction,
                schedule: period.schedule,
                scheduleReview: period.review,
            });
        }
    }

    // 3. Everything those periods are worked out from.
    const ranges = mergeRanges(periods.map((period) => [period.periodStart, period.periodEnd] as const));
    const inRanges =
        <Column extends string>(column: Column) =>
        (eb: any) =>
            eb.or(ranges.map(([start, end]) => eb.and([eb(column, '>=', start), eb(column, '<=', end)])));
    const completions =
        ranges.length === 0
            ? []
            : await all(reader, sqlFor.selectFrom('chore_completions').selectAll().where(inRanges('date_due')).orderBy('date_due').orderBy('id'));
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

    // A family may choose a later first payday than the first reward. Keep that work visible until covered.
    const unscheduled: AllowanceBoard['unscheduled'] = [];
    for (const row of unseen) {
        const { completed_by: memberId, date_due: day, chore_id: choreId } = row;
        if (!day || !memberId || day > asOf || beaten.has(row.id)) continue;
        const chore = choreList.find((c) => c.id === choreId);
        const reward = chore && worthOf(termsOn(chore, day)).reward;
        if (!chore || !reward) continue;
        if (periods.some((p) => p.memberId === memberId && p.periodStart <= day && p.periodEnd >= day)) continue;
        if (settlements.some((s) => s.familyMemberId === memberId && s.periodStart <= day && s.periodEnd >= day)) continue;
        const paid = await all(
            reader,
            sqlFor.selectFrom('allowance_reward_payments').select('completion_id').where('chore_id', '=', chore.id).where('date_due', '=', day)
        );
        if (!paid.length) unscheduled.push({ memberId, day, choreId: chore.id, ...reward });
    }
    return { unscheduled, paydays: paydayRows, terms: termsRows, chores, completions, settlements: settlementRows, items, rewards, ledger, periods };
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
        ledgerPaid.push({
            memberId: key.memberId,
            periodStart: key.periodStart,
            periodEnd: key.periodEnd,
            unit: (row.currency ?? key.unit).trim().toUpperCase(),
            amount: row.amount,
        });
    }
    return {
        paydays: raw.paydays.map(toPaydayRow),
        terms: raw.terms.map(toTermsRow),
        chores: toChores(raw.chores),
        completions: raw.completions.map(toCompletion),
        settlements: raw.settlements.map(toSettlementRow),
        items: raw.items.map(toItem),
        rewardPayments: raw.rewards.map(toReward),
        ledgerPaid,
        periods: raw.periods,
        unscheduled: raw.unscheduled,
    };
}

const EMPTY: AllowanceBoard = {
    unscheduled: [],
    paydays: [],
    terms: [],
    chores: [],
    completions: [],
    settlements: [],
    items: [],
    rewardPayments: [],
    ledgerPaid: [],
    periods: [],
};

/** The tables the board is read from: a change to any of them reads it again. */
export const ALLOWANCE_BOARD_TABLES = [
    'chores',
    'chore_versions',
    'time_off',
    'time_off_jobs',
    'chore_completions',
    'family_members',
    'allowance_settlements',
    'allowance_settlement_items',
    'allowance_reward_payments',
    'allowance_transactions',
    'allowance_paydays',
    'allowance_terms',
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
    /** How much of a whole cycle it is, and why a parent must look at a period never settled before it is paid. */
    fraction: number;
    schedule: AllowanceSchedule | null;
    scheduleReview: BoardPeriod['scheduleReview'];
}

/**
 * A member's periods worked out: those never settled, by their schedule, and those settled whose work has changed.
 * A settled period whose work is as it was is left out, and so is one never settled with nothing done in it, unless
 * it has not ended or cannot be paid yet.
 */
export function reviewAllowance(member: { id: string }, board: AllowanceBoard, precision: (unit: string) => number): BoardReview[] {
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
            board.items
                .filter((item) => otherPeriods.has(item.settlementId) && item.dateDue >= period.periodStart && item.dateDue <= period.periodEnd)
                .map((item) => item.completionId)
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
                base: baseOf(period.baseParts, precision),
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
        // A period with nothing done in it is shown while it runs, for a member with a base to earn; never once due.
        if (review.kind === 'new' && !review.unit && !Object.keys(review.due).length && !review.heldRewards.length) continue;
        if (review.kind === 'new' && !hasWork && (period.state === 'due' || Object.keys(review.base).length === 0)) continue;
        reviews.push({
            ...review,
            memberId: member.id,
            payableOn: period.payableOn,
            state: period.state,
            fraction: period.fraction,
            schedule: period.schedule,
            scheduleReview: period.scheduleReview,
        });
    }
    return reviews.sort((left, right) => (left.periodStart < right.periodStart ? -1 : left.periodStart > right.periodStart ? 1 : 0));
}

/** Chore rows and early confirmations only need dates, without the settlement evidence. */
export function usePaydayVersions(): QueryResult<Pick<AllowanceBoard, 'paydays' | 'terms'>> {
    return useLiveRead(
        currentDevice().db,
        ['allowance_paydays', 'allowance_terms'],
        async (reader) => ({
            paydays: await all(reader, sqlFor.selectFrom('allowance_paydays').selectAll()),
            terms: await all(reader, sqlFor.selectFrom('allowance_terms').selectAll()),
        }),
        (raw) => ({ paydays: raw.paydays.map(toPaydayRow), terms: raw.terms.map(toTermsRow) }),
        { paydays: [], terms: [] },
        []
    );
}

const NOTHING_SETTLED: ReadonlyMap<string, 'paid' | 'skipped'> = new Map();

/** Live. How the period `day` falls in was last settled, for each member it has been settled for. */
export function useSettledOn(day: Day): QueryResult<ReadonlyMap<string, 'paid' | 'skipped'>> {
    return useLiveRead(
        currentDevice().db,
        ['allowance_settlements'],
        (reader) =>
            all(
                reader,
                sqlFor
                    .selectFrom('allowance_settlements')
                    .select(['family_member_id', 'revision', 'outcome'])
                    .where('period_start', '<=', day)
                    .where('period_end', '>=', day)
                    .orderBy('revision')
            ),
        // Later revisions replace earlier ones.
        (rows): ReadonlyMap<string, 'paid' | 'skipped'> => new Map(rows.map((row) => [row.family_member_id!, row.outcome === 'skipped' ? 'skipped' : 'paid'])),
        NOTHING_SETTLED,
        [day]
    );
}

const NO_PERIODS: SettledPeriod[] = [];

/**
 * Live. The periods paid that reach `day` or later, and that a change to a chore could move. One settled before each
 * job's part was recorded cannot be: it keeps the sums it was paid by.
 */
export function usePaidPeriodsFrom(day: Day): QueryResult<SettledPeriod[]> {
    return useLiveRead(
        currentDevice().db,
        ['allowance_settlements'],
        (reader) => all(reader, sqlFor.selectFrom('allowance_settlements').selectAll().where('period_end', '>=', day).orderBy('period_start')),
        (rows) =>
            Array.from(latestOf(rows.map(toSettlementRow)).values())
                .filter((settlement) => settlement.outcome === 'paid' && settlement.assignedWeights)
                .map(({ familyMemberId, periodStart, periodEnd }) => ({ memberId: familyMemberId, periodStart, periodEnd })),
        NO_PERIODS,
        [day]
    );
}
