import { RRule, RRuleSet } from 'rrule';
import type { Chore, ChoreCompletion, Day } from './types';

// When a chore falls due, and whose turn it is.
//
// A chore with no rule is due once, on its start day. One with a rule is due on each day the rule gives, less its
// skipped days. A rotating chore is due for one of its assignees at a time, in the order they are assigned: the
// next each day, week or month the chore falls due, counted from its start.
//
// Days are handled as dates at UTC midnight, as the day list draws them. Working out a rule's days is the costly
// part, so recent answers are kept.

const SET_CACHE_LIMIT = 128;
const RANGE_CACHE_LIMIT = 256;
const ROTATION_CACHE_LIMIT = 512;
const setCache = new Map<string, RRuleSet | null>();
const rangeCache = new Map<string, number[]>();
const rotationCache = new Map<string, number>();

/** Reads a kept answer, and marks it as the most recently used. */
function recall<T>(cache: Map<string, T>, key: string): T | undefined {
    if (!cache.has(key)) return undefined;
    const value = cache.get(key) as T;
    cache.delete(key);
    cache.set(key, value);
    return value;
}

function keep<T>(cache: Map<string, T>, key: string, value: T, limit: number): T {
    cache.set(key, value);
    if (cache.size > limit) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
    }
    return value;
}

/** A date at UTC midnight of the day it falls on in UTC. */
export function toUtcDay(date: Date | string | number): Date {
    const value = new Date(date);
    return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

/** `YYYY-MM-DD` of a date at UTC midnight. */
export function dayKey(date: Date): Day {
    return toUtcDay(date).toISOString().slice(0, 10);
}

const isSameUtcDay = (left: Date, right: Date) => dayKey(left) === dayKey(right);

/** A skipped day as `YYYY-MM-DD`, from however it was written. */
function skippedDay(value: string): Day | null {
    const trimmed = String(value || '').trim();
    if (!trimmed) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    if (/^\d{8}$/.test(trimmed)) return `${trimmed.slice(0, 4)}-${trimmed.slice(4, 6)}-${trimmed.slice(6, 8)}`;
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : dayKey(parsed);
}

function skippedDays(exdates: readonly string[]): Day[] {
    return Array.from(new Set(exdates.map(skippedDay).filter((day): day is Day => day !== null))).sort();
}

type Schedule = Pick<Chore, 'rrule' | 'startDate' | 'exdates'>;

const ruleOf = (chore: Schedule) =>
    String(chore.rrule || '')
        .replace(/^RRULE:/i, '')
        .trim();

function scheduleKey(chore: Schedule): string | null {
    const rule = ruleOf(chore);
    if (!rule) return null;
    return JSON.stringify([rule, dayKey(new Date(chore.startDate)), skippedDays(chore.exdates)]);
}

function occurrenceSet(chore: Schedule): RRuleSet | null {
    const key = scheduleKey(chore);
    if (key === null) return null;
    const kept = recall(setCache, key);
    if (kept !== undefined) return kept;
    try {
        const set = new RRuleSet();
        const rule = new RRule({ ...RRule.parseString(ruleOf(chore)), dtstart: toUtcDay(chore.startDate) });
        // rrule ships two builds whose RRule types TypeScript tells apart; at run time they are the same class.
        set.rrule(rule as unknown as Parameters<RRuleSet['rrule']>[0]);
        for (const day of skippedDays(chore.exdates)) set.exdate(new Date(`${day}T00:00:00Z`));
        return keep(setCache, key, set, SET_CACHE_LIMIT);
    } catch {
        return keep(setCache, key, null, SET_CACHE_LIMIT);
    }
}

/** The days between two dates, both included, that a chore falls due. */
export function occurrencesBetween(chore: Schedule, start: Date, end: Date): Date[] {
    const from = toUtcDay(start);
    const to = toUtcDay(end);
    if (to.getTime() < from.getTime()) return [];

    const schedule = scheduleKey(chore);
    const rangeKey = schedule ? JSON.stringify([schedule, from.getTime(), to.getTime()]) : null;
    if (rangeKey) {
        const kept = recall(rangeCache, rangeKey);
        if (kept) return kept.map((time) => new Date(time));
    }

    const set = occurrenceSet(chore);
    if (!set) {
        // A rule that cannot be read gives no days at all; no rule at all means the start day alone.
        if (ruleOf(chore)) return rangeKey ? (keep(rangeCache, rangeKey, [], RANGE_CACHE_LIMIT), []) : [];
        const day = toUtcDay(chore.startDate);
        return day.getTime() >= from.getTime() && day.getTime() <= to.getTime() ? [day] : [];
    }

    const days = set.between(from, to, true).map((entry) => toUtcDay(entry));
    if (rangeKey)
        keep(
            rangeCache,
            rangeKey,
            days.map((day) => day.getTime()),
            RANGE_CACHE_LIMIT
        );
    return days;
}

/** How many turns a rotation has moved on by `date`: one per day, week or month in which the chore fell due. */
function rotationIndex(chore: Pick<Chore, 'rrule' | 'startDate' | 'exdates' | 'rotationType'>, date: Date): number {
    if (chore.rotationType === 'none') return 0;
    const start = toUtcDay(chore.startDate);
    const on = toUtcDay(date);
    const schedule = scheduleKey(chore);
    const key = schedule ? JSON.stringify([schedule, chore.rotationType, on.getTime()]) : null;
    if (key) {
        const kept = recall(rotationCache, key);
        if (kept !== undefined) return kept;
    }

    const days = occurrencesBetween(chore, start, on);
    let index = 0;
    if (days.length > 0) {
        if (chore.rotationType === 'daily') {
            index = days.length - 1;
        } else if (chore.rotationType === 'weekly') {
            index = new Set(days.map((day) => Math.floor(Math.floor((day.getTime() - start.getTime()) / 86400000) / 7))).size - 1;
        } else {
            index = new Set(days.map((day) => (day.getUTCFullYear() - start.getUTCFullYear()) * 12 + (day.getUTCMonth() - start.getUTCMonth()))).size - 1;
        }
    }
    index = Math.max(0, index);
    return key ? keep(rotationCache, key, index, ROTATION_CACHE_LIMIT) : index;
}

// Replay from the anchor, even for a one-day view. Keep the actual holder within a week or month.
// If everyone is away, leave the cursor in place until someone can take the job.
const availableTurns = new Map<string, Map<Day, string | null>>();
function availableTurn(chore: Chore, on: Date): string | null {
    const key = JSON.stringify([scheduleKey(chore), chore.rotationType, chore.assigneeIds, chore.timeOff]);
    const prior = recall(availableTurns, key);
    const target = dayKey(on);
    if (prior?.has(target)) return prior.get(target)!;
    const turns = new Map<Day, string | null>();
    const start = toUtcDay(chore.startDate);
    const people = chore.assigneeIds;
    let cursor = 0;
    let holder = -1;
    let block = -1;
    for (const date of occurrencesBetween(chore, start, on)) {
        const day = dayKey(date);
        const offset = Math.round((date.getTime() - start.getTime()) / 86400000);
        const index =
            chore.rotationType === 'weekly'
                ? Math.floor(offset / 7)
                : chore.rotationType === 'monthly'
                  ? date.getUTCFullYear() * 12 + date.getUTCMonth()
                  : offset;
        const away = (id: string) => chore.timeOff?.some((t) => t.memberId === id && t.firstDay <= day && day < t.returnDay);
        if (block !== index || holder < 0 || away(people[holder]!)) {
            block = index;
            holder = -1;
            for (let i = 0; i < people.length; i++) {
                const candidate = (cursor + i) % people.length;
                if (!away(people[candidate]!)) {
                    holder = candidate;
                    cursor = (holder + 1) % people.length;
                    break;
                }
            }
        }
        turns.set(day, holder < 0 ? null : people[holder]!);
    }
    keep(availableTurns, key, turns, ROTATION_CACHE_LIMIT);
    return turns.get(target) ?? null;
}

/** Resolve availability block by block. Optional jobs never rotate. */
export function assigneesOn(chore: Chore, date: Date): string[] {
    const on = toUtcDay(date);
    if (occurrencesBetween(chore, on, on).length === 0) return [];
    const day = dayKey(on);
    if (!ruleOf(chore) || chore.rotationType === 'none' || chore.isUpForGrabs || !chore.assigneeIds.length)
        return chore.assigneeIds.filter((id) => !chore.timeOff?.some((t) => t.memberId === id && t.firstDay <= day && day < t.returnDay));
    const turn = chore.timeOff?.length ? availableTurn(chore, on) : chore.assigneeIds[rotationIndex(chore, on) % chore.assigneeIds.length];
    return turn ? [turn] : [];
}

export function isDueOn(chore: Chore, date: Date): boolean {
    return assigneesOn(chore, date).length > 0;
}

/** Whether a completion stands as done. */
export const isDone = (completion: Pick<ChoreCompletion, 'completedAt'>) => completion.completedAt !== null;

/** Whether `people` have nothing left to do of a chore on a day: each has done it, or it was up for grabs and someone has. */
export function isDoneBy(chore: Pick<Chore, 'id' | 'isUpForGrabs'>, completions: readonly ChoreCompletion[], day: Day, people: readonly string[]): boolean {
    const done = completions.filter((completion) => completion.choreId === chore.id && completion.dateDue === day && isDone(completion));
    if (chore.isUpForGrabs) return done.length > 0;
    return people.length > 0 && people.every((person) => done.some((completion) => completion.completedBy === person));
}

/**
 * Of several completions, the one that counts: the earliest done, and among those made in the same moment the one
 * with the lowest id, so every device picks the same.
 */
export function firstCompletion<T extends Pick<ChoreCompletion, 'id' | 'completedAt'>>(completions: readonly T[]): T | null {
    let first: T | null = null;
    let firstTime = Number.POSITIVE_INFINITY;
    for (const completion of completions) {
        const parsed = new Date(completion.completedAt || '').getTime();
        const time = Number.isFinite(parsed) ? parsed : Number.POSITIVE_INFINITY;
        if (first === null || time < firstTime || (time === firstTime && completion.id.localeCompare(first.id) < 0)) {
            first = completion;
            firstTime = time;
        }
    }
    return first;
}

export interface XpTally {
    current: number;
    possible: number;
}

/**
 * Each member's XP for one day: what they could earn from the chores due to them, by weight, and what they have.
 * A chore with a fixed reward earns money, not XP. An up-for-grabs chore counts for whoever did it, or, until
 * someone has, as possible for everyone it is offered to. A negative weight takes XP away and adds nothing to what
 * is possible.
 *
 * Who completed a chore is kept on the completion, so XP earned stays with that person even if the chore's
 * schedule or rotation has changed since.
 */
export function xpForDay(chores: readonly Chore[], completions: readonly ChoreCompletion[], memberIds: readonly string[], date: Date): Record<string, XpTally> {
    const day = dayKey(date);
    const tally: Record<string, XpTally> = {};
    for (const id of memberIds) tally[id] = { current: 0, possible: 0 };
    const doneByChore = new Map<string, ChoreCompletion[]>();
    for (const completion of completions) {
        if (completion.dateDue !== day || !isDone(completion)) continue;
        const list = doneByChore.get(completion.choreId) ?? [];
        list.push(completion);
        doneByChore.set(completion.choreId, list);
    }

    for (const chore of chores) {
        if (chore.rewardType === 'fixed') continue;
        const weight = Number(chore.weight || 0);
        if (!Number.isFinite(weight) || weight === 0) continue;
        const done = doneByChore.get(chore.id) ?? [];
        const assigned = assigneesOn(chore, date);

        if (chore.isUpForGrabs) {
            const winner = firstCompletion(done);
            if (winner) {
                const entry = tally[winner.completedBy];
                if (!entry) continue;
                if (weight > 0) entry.possible += weight;
                entry.current += weight;
            } else {
                for (const id of assigned) {
                    const entry = tally[id];
                    if (entry && weight > 0) entry.possible += weight;
                }
            }
            continue;
        }

        const counted = [...assigned];
        for (const completion of done) if (!counted.includes(completion.completedBy)) counted.push(completion.completedBy);
        for (const id of counted) {
            const entry = tally[id];
            if (!entry) continue;
            if (weight > 0) entry.possible += weight;
            if (done.some((completion) => completion.completedBy === id)) entry.current += weight;
        }
    }
    return tally;
}

/** The last day a chore ever falls due; `null` when it goes on without end, or never falls due at all. */
export function lastOccurrence(chore: Schedule): Date | null {
    const rule = ruleOf(chore);
    if (!rule) return toUtcDay(chore.startDate);
    if (!/(^|;)(COUNT|UNTIL)=/i.test(rule)) return null;
    const days = occurrenceSet(chore)?.all() ?? [];
    return days.length > 0 ? toUtcDay(days[days.length - 1]!) : null;
}

/** The first day after `date`, or from it when `inclusive`, that a chore falls due; `null` when it never does again. */
export function nextOccurrence(chore: Schedule, date: Date, inclusive = false): Date | null {
    const from = toUtcDay(date);
    const set = occurrenceSet(chore);
    if (!set) {
        if (ruleOf(chore)) return null;
        const day = toUtcDay(chore.startDate);
        return (inclusive ? day.getTime() >= from.getTime() : day.getTime() > from.getTime()) ? day : null;
    }
    return set.after(from, inclusive) ?? null;
}
