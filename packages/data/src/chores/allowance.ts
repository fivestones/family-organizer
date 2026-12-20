import { Frequency, RRule } from 'rrule';
import { addDays, dateToDay } from './family-day';
import { assigneesOn, isDone, occurrencesBetween, toUtcDay } from './schedule';
import type { Chore, ChoreCompletion, Day } from './types';

// An allowance period: the days between two of a member's paydays, how much of what they were given to do they
// did, weighted, what that earns of their allowance, and what fixed rewards they picked up. Which completions it
// pays for are marked as paid with it, so each is paid once.

export interface AllowancePeriod {
    /** The member and the period's first day, which no other period of theirs shares. */
    id: string;
    familyMemberId: string;
    /** UTC midnight. */
    periodStartDate: Date;
    /** UTC midnight, inclusive. */
    periodEndDate: Date;
    totalWeight: number;
    completedWeight: number;
    percentage: number;
    /** The share of the allowance the weighted chores earn. Fixed rewards are apart from it. */
    calculatedAmount: number;
    lastCalculatedAt: Date;
    isStale: boolean;
    status?: 'pending' | 'calculated' | 'skipped' | 'distributed' | 'in-progress';
    /** The completions the period pays for, done or not, marked as paid with it. */
    completionsToMark: string[];
    /** By currency. */
    fixedRewardsEarned: Record<string, number>;
    /** How much of the percentage chores up for grabs earned. */
    upForGrabsContributionPercentage: number;
    /** The first family day a parent can pay it: its last day plus the member's delay. */
    payableOn?: Day;
}

/** A recurrence rule on a start day, without its `RRULE:` label. `null` when there is none or it cannot be read. */
export function allowanceRule(rrule: string | null | undefined, start: Day | Date): RRule | null {
    if (!rrule) return null;
    try {
        return new RRule({ ...RRule.parseString(rrule.replace(/^RRULE:/, '')), dtstart: toUtcDay(start) });
    } catch {
        return null;
    }
}

/** Steps a date on by a rule's own interval, less a day: the end of a period that has no payday after it. */
function endFromFrequency(start: Date, rule: RRule, fallbackYears: number): Date {
    const end = new Date(start);
    const interval = rule.options.interval || 1;
    const freq = rule.options.freq;
    if (freq === Frequency.DAILY) end.setUTCDate(start.getUTCDate() + interval - 1);
    else if (freq === Frequency.WEEKLY) end.setUTCDate(start.getUTCDate() + 7 * interval - 1);
    else if (freq === Frequency.MONTHLY) end.setUTCMonth(start.getUTCMonth() + interval, start.getUTCDate() - 1);
    else end.setUTCFullYear(start.getUTCFullYear() + fallbackYears);
    return end;
}

/**
 * The allowance period a day falls in, by the member's rule from its start day: from the payday on or before the
 * day to the day before the next. `null` before the first payday, or for a rule that cannot be read.
 */
export function allowancePeriodForDate(date: Date, rrule: string | null | undefined, startDate: Day | Date): { startDate: Date; endDate: Date } | null {
    const rule = allowanceRule(rrule, startDate);
    if (!rule) return null;
    const day = toUtcDay(date);
    try {
        const start = rule.between(day, day, true)[0] ?? rule.before(day, false);
        if (!start) return null;

        let end: Date;
        const nextPayday = rule.after(start, false);
        if (nextPayday) {
            end = new Date(nextPayday);
            end.setUTCDate(end.getUTCDate() - 1);
        } else if (rule.options.until && start >= rule.options.until) {
            end = new Date(rule.options.until);
        } else if (rule.options.count === 1) {
            end = endFromFrequency(start, rule, 1);
        } else {
            end = endFromFrequency(start, rule, 10);
            if (rule.options.until && end > rule.options.until) end = new Date(rule.options.until);
        }

        const startDay = toUtcDay(start);
        const endDay = toUtcDay(end);
        return endDay < startDay ? { startDate: startDay, endDate: startDay } : { startDate: startDay, endDate: endDay };
    } catch {
        return null;
    }
}

export interface AllowanceWindow {
    /** UTC midnight. */
    startDate: Date;
    /** UTC midnight, inclusive. */
    endDate: Date;
    /** The first family day it can be paid: its last day plus the delay, so its last day itself when there is none. */
    payableOn: Day;
    /** `running` while the day given is in it, `waiting` once it has ended until it can be paid, `due` from then on. */
    state: 'running' | 'waiting' | 'due';
}

/**
 * A member's allowance periods, by the paydays their rule gives from its start date, up to the one `asOf` falls in.
 * Each runs from a payday to the day before the next, the first from the start date, and is left out when it ended
 * before `from`. Days are family days, compared as keys, so the answer is the same in every time zone; and the period
 * `asOf` is in is always found, however far off its end, a month away or more.
 */
export function allowanceWindows(rrule: string | null | undefined, startDate: Day | Date, delayDays: number, from: Date, asOf: Day): AllowanceWindow[] {
    const rule = allowanceRule(rrule, startDate);
    if (!rule) return [];
    const start = toUtcDay(startDate);
    const today = toUtcDay(`${asOf}T00:00:00Z`);
    if (today < start) return [];
    const delay = Math.max(0, Math.floor(Number(delayDays) || 0));

    let paydays: Date[];
    try {
        // Every payday to the day given, and the first after it, which closes the period it is in.
        const after = rule.after(today, false);
        paydays = [...rule.between(start, today, true), ...(after ? [after] : [])];
    } catch {
        return [];
    }
    const boundaries = Array.from(new Set([start, ...paydays].map((day) => toUtcDay(day).getTime())))
        .sort((left, right) => left - right)
        .map((time) => new Date(time));

    const windows: AllowanceWindow[] = [];
    for (let index = 0; index + 1 < boundaries.length; index += 1) {
        const periodStart = boundaries[index];
        const nextPayday = boundaries[index + 1];
        if (!periodStart || !nextPayday || periodStart > today) break;
        const lastDay = addDays(dateToDay(nextPayday), -1);
        const periodEnd = toUtcDay(`${lastDay}T00:00:00Z`);
        if (periodEnd < from) continue;
        const payableOn = addDays(lastDay, delay);
        const state = asOf >= payableOn ? 'due' : asOf <= lastDay ? 'running' : 'waiting';
        windows.push({ startDate: periodStart, endDate: periodEnd, payableOn, state });
    }
    return windows;
}

/** The days of a period a chore falls to a member on. */
export function choreDaysForMemberInPeriod(chore: Chore, memberId: string, periodStart: Date, periodEnd: Date): Date[] {
    if (!chore.rrule) {
        const day = toUtcDay(`${chore.startDate}T00:00:00Z`);
        return day >= periodStart && day <= periodEnd && assigneesOn(chore,day).includes(memberId) ? [day] : [];
    }
    try {
        return occurrencesBetween(chore, periodStart, periodEnd)
            .filter((occurrence) => assigneesOn(chore, occurrence).includes(memberId))
            .map((occurrence) => toUtcDay(occurrence));
    } catch {
        return [];
    }
}

/** The weight of every chore given a member in a period, each day it falls to them: what their share is out of. */
export function assignedWeight(memberId: string, periodStart: Date, periodEnd: Date, chores: readonly Chore[]): number {
    let total = 0;
    for (const chore of chores) {
        if (chore.isUpForGrabs) continue;
        const weight = chore.weight ?? 0;
        if (weight === 0) continue;
        total += choreDaysForMemberInPeriod(chore, memberId, periodStart, periodEnd).length * weight;
    }
    return total;
}

/**
 * A period's sums for a member: the weight of every chore given them in it (not those up for grabs), the weight of
 * what they did, what that earns of `allowanceAmount`, and fixed rewards. `completions` are the member's unpaid
 * ones; those due in the period are the ones it pays for.
 */
export function allowancePeriodDetails(
    memberId: string,
    periodStart: Date,
    periodEnd: Date,
    allowanceAmount: number,
    chores: readonly Chore[],
    completions: readonly ChoreCompletion[]
): AllowancePeriod {
    const totalWeight = assignedWeight(memberId, periodStart, periodEnd, chores);
    let completedWeight = 0;
    let upForGrabsCompletedWeight = 0;
    const completionsToMark: string[] = [];
    const fixedRewardsEarned: Record<string, number> = {};
    const choresById = new Map(chores.map((chore) => [chore.id, chore]));

    const startMs = periodStart.getTime();
    const dayAfterEnd = new Date(periodEnd);
    dayAfterEnd.setUTCDate(dayAfterEnd.getUTCDate() + 1);
    const endMs = toUtcDay(dayAfterEnd).getTime();

    for (const completion of completions) {
        const chore = choresById.get(completion.choreId);
        if (!completion.dateDue || !chore) continue;
        const dueMs = toUtcDay(`${completion.dateDue}T00:00:00Z`).getTime();
        if (dueMs < startMs || dueMs >= endMs) continue;

        completionsToMark.push(completion.id);
        if (!isDone(completion)) continue;
        if (chore.isUpForGrabs) {
            if (chore.rewardType === 'fixed' && chore.rewardAmount && chore.rewardCurrency) {
                const currency = chore.rewardCurrency.toUpperCase();
                fixedRewardsEarned[currency] = (fixedRewardsEarned[currency] ?? 0) + chore.rewardAmount;
            } else if (chore.rewardType === 'weight' && chore.weight) {
                completedWeight += chore.weight;
                upForGrabsCompletedWeight += chore.weight;
            }
        } else if ((chore.weight ?? 0) !== 0) {
            completedWeight += chore.weight ?? 0;
        }
    }

    const percentage = totalWeight === 0 ? 0 : (completedWeight / totalWeight) * 100;
    return {
        id: `${memberId}-${periodStart.toISOString()}`,
        familyMemberId: memberId,
        periodStartDate: periodStart,
        periodEndDate: periodEnd,
        totalWeight,
        completedWeight,
        percentage,
        calculatedAmount: (percentage / 100) * (allowanceAmount || 0),
        lastCalculatedAt: new Date(),
        isStale: false,
        status: 'calculated',
        completionsToMark,
        fixedRewardsEarned,
        upForGrabsContributionPercentage: totalWeight === 0 ? 0 : (upForGrabsCompletedWeight / totalWeight) * 100,
    };
}

export interface UpForGrabsClaims {
    /** Completions that lost to an earlier claim of the same chore on the same day. */
    supersededCompletionIds: Set<string>;
    /** Each winning claim, with every claim of its chore and day, its own among them. */
    completionIdsByWinnerId: Map<string, string[]>;
}

/**
 * Two people can both have claimed a chore up for grabs on one day, from devices that had not yet heard of each
 * other. The first to finish it has done it; the others are paid for with it, so none is paid twice.
 */
export function upForGrabsClaims(completions: readonly ChoreCompletion[], chores: readonly Chore[]): UpForGrabsClaims {
    const upForGrabs = new Set(chores.filter((chore) => chore.isUpForGrabs).map((chore) => chore.id));
    const groups = new Map<string, ChoreCompletion[]>();
    for (const completion of completions) {
        if (!isDone(completion) || !completion.dateDue || !upForGrabs.has(completion.choreId)) continue;
        const key = `${completion.choreId}:${completion.dateDue}`;
        groups.set(key, [...(groups.get(key) ?? []), completion]);
    }

    const supersededCompletionIds = new Set<string>();
    const completionIdsByWinnerId = new Map<string, string[]>();
    const time = (completion: ChoreCompletion) => {
        const ms = new Date(completion.completedAt ?? '').getTime();
        return Number.isFinite(ms) ? ms : Number.POSITIVE_INFINITY;
    };
    for (const group of Array.from(groups.values())) {
        const winner = [...group].sort((left, right) => time(left) - time(right) || left.id.localeCompare(right.id))[0];
        if (!winner) continue;
        const ids = group.map((completion) => completion.id);
        completionIdsByWinnerId.set(winner.id, ids);
        for (const id of ids) if (id !== winner.id) supersededCompletionIds.add(id);
    }
    return { supersededCompletionIds, completionIdsByWinnerId };
}

/** The completions a payout marks as paid: each winning claim with the claims it beat. */
export function expandUpForGrabsAwardIds(completionIds: readonly string[], completionIdsByWinnerId: ReadonlyMap<string, readonly string[]>): string[] {
    return Array.from(new Set(completionIds.flatMap((id) => completionIdsByWinnerId.get(id) ?? [id])));
}
