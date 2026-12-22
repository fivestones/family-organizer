import { RRule, RRuleSet } from 'rrule';
import { addDays, dayToDate } from './family-day';
import type { Chore, ChoreCompletion, ChoreTerms, Day } from './types';
import { choreStart, stretchesOf, stretchOn, termsOn, type Scheduled, type Stretch } from './versions';

// When a chore falls due, and whose turn it is.
//
// Each of a chore's days is worked out from the version of it in force that day. With no rule it is due once, on its
// start day. With one it is due on each day the rule gives, less its skipped days and any it is paused or ended for. A
// rotating chore is due for one of its assignees at a time, in the order they are assigned: the next each day, week or
// month the chore falls due.
//
// Days are handled as dates at UTC midnight, as the day list draws them. Working out a rule's days is the costly
// part, so recent answers are kept.

const SET_CACHE_LIMIT = 128;
const RANGE_CACHE_LIMIT = 256;
const setCache = new Map<string, RRuleSet | null>();
const rangeCache = new Map<string, number[]>();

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

/** One rule, and the days skipped from it. */
type Repeat = Pick<ChoreTerms, 'rrule' | 'startDate'> & Pick<Chore, 'exdates'>;

const ruleOf = (chore: Pick<Repeat, 'rrule'>) =>
    String(chore.rrule || '')
        .replace(/^RRULE:/i, '')
        .trim();

function scheduleKey(chore: Repeat): string | null {
    const rule = ruleOf(chore);
    if (!rule) return null;
    return JSON.stringify([rule, dayKey(new Date(chore.startDate)), skippedDays(chore.exdates)]);
}

function occurrenceSet(chore: Repeat): RRuleSet | null {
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

/** The days between two dates, both included, that one rule gives. */
function repeatDays(chore: Repeat, start: Date, end: Date): Date[] {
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

/** The last day of a stretch on which its chore may be due; `null` when there is none to it. An open pause stops it. */
function lastDayOf(chore: Scheduled, stretch: Stretch): Day | null {
    const pausedFrom = chore.pauseState?.mode === 'open-ended' ? chore.pauseState.pauseStartDate : null;
    const end = stretch.until && pausedFrom ? (stretch.until < pausedFrom ? stretch.until : pausedFrom) : (stretch.until ?? pausedFrom);
    return end && addDays(end, -1);
}

const repeatOf = (chore: Scheduled, stretch: Stretch): Repeat => ({ rrule: stretch.terms.rrule, startDate: stretch.terms.startDate, exdates: chore.exdates });

/** The days between two dates, both included, that a chore falls due. */
export function occurrencesBetween(chore: Scheduled, start: Date, end: Date): Date[] {
    const days: Date[] = [];
    stretchesOf(chore.versions).forEach((stretch, index) => {
        if (stretch.terms.isEnded) return;
        const lastDay = lastDayOf(chore, stretch);
        const from = index === 0 ? start : new Date(Math.max(toUtcDay(start).getTime(), dayToDate(stretch.from).getTime()));
        const to = lastDay ? new Date(Math.min(toUtcDay(end).getTime(), dayToDate(lastDay).getTime())) : end;
        if (toUtcDay(from).getTime() <= toUtcDay(to).getTime()) days.push(...repeatDays(repeatOf(chore, stretch), from, to));
    });
    return days;
}

/** Which day, week or month of a rotation a day is in. Weeks are counted from the chore's start. */
function blockOf(terms: ChoreTerms, day: Date): number {
    if (terms.rotationType === 'monthly') return day.getUTCFullYear() * 12 + day.getUTCMonth();
    const offset = Math.round((day.getTime() - toUtcDay(terms.startDate).getTime()) / 86400000);
    return terms.rotationType === 'weekly' ? Math.floor(offset / 7) : offset;
}

interface Turns {
    /** The last day they have been worked out to. */
    through: Day;
    holders: Map<Day, string | null>;
}
const turnsOf = new WeakMap<object, Map<Day, Turns>>();
/** Turns are worked out this far past the day asked for, so that a list of days asks once. */
const TURNS_AHEAD_DAYS = 62;

const rotates = (terms: ChoreTerms) => Boolean(terms.rrule) && terms.rotationType !== 'none' && !terms.isUpForGrabs && terms.assigneeIds.length > 0;

/**
 * Whose turn a day is. The turns are played forward from the day they began, even for one day's answer, so that a week
 * or a month stays with whoever holds it. With everyone away the turn waits until someone can take it.
 */
function turnOn(chore: Scheduled, on: Date): string | null {
    const day = dayKey(on);
    const first = stretchOn(chore.versions, day);
    const known = turnsOf.get(chore) ?? new Map<Day, Turns>();
    turnsOf.set(chore, known);
    const had = known.get(first.turnsFrom);
    if (had && day <= had.through) return had.holders.get(day) ?? null;

    // Nothing about whose turn it is changes between one stretch that begins the turns again and the next.
    const people = first.terms.assigneeIds;
    const away = (id: string, when: Day) => chore.timeOff?.some((time) => time.memberId === id && time.firstDay <= when && when < time.returnDay);
    const holders = new Map<Day, string | null>();
    const through = addDays(day, TURNS_AHEAD_DAYS);
    const next = stretchesOf(chore.versions).find((stretch) => stretch.from > day && stretch.turnsFrom !== first.turnsFrom);
    const last = next && next.from <= through ? addDays(next.from, -1) : through;
    let cursor = Math.max(0, first.startsWith ? people.indexOf(first.startsWith) : 0);
    let holder = -1;
    let block = Number.NaN;
    for (const date of occurrencesBetween(chore, dayToDate(first.turnsFrom), dayToDate(last))) {
        const due = dayKey(date);
        const index = blockOf(first.terms, date);
        if (block !== index || holder < 0 || away(people[holder]!, due)) {
            block = index;
            holder = -1;
            for (let step = 0; step < people.length; step += 1) {
                const candidate = (cursor + step) % people.length;
                if (away(people[candidate]!, due)) continue;
                holder = candidate;
                cursor = (holder + 1) % people.length;
                break;
            }
        }
        holders.set(due, holder < 0 ? null : people[holder]!);
    }
    known.set(first.turnsFrom, { through: last < day ? day : last, holders });
    return holders.get(day) ?? null;
}

/** Whom a chore falls to on a day it is due. */
export function peopleOn(chore: Scheduled, on: Date): string[] {
    const day = dayKey(on);
    const terms = termsOn(chore, day);
    if (rotates(terms)) {
        const turn = turnOn(chore, on);
        return turn ? [turn] : [];
    }
    return terms.assigneeIds.filter((id) => !chore.timeOff?.some((time) => time.memberId === id && time.firstDay <= day && day < time.returnDay));
}

/** Whom a chore falls to on a day: nobody when it is not due. */
export function assigneesOn(chore: Scheduled, date: Date): string[] {
    const on = toUtcDay(date);
    return occurrencesBetween(chore, on, on).length === 0 ? [] : peopleOn(chore, on);
}

/** The days between two dates, both included, that a chore falls to someone. */
export function daysFor(chore: Scheduled, memberId: string, start: Date, end: Date): Date[] {
    return occurrencesBetween(chore, start, end).filter((day) => peopleOn(chore, day).includes(memberId));
}

export function isDueOn(chore: Scheduled, date: Date): boolean {
    return assigneesOn(chore, date).length > 0;
}

/** Whether a completion stands as done. */
export const isDone = (completion: Pick<ChoreCompletion, 'completedAt'>) => completion.completedAt !== null;

/** Whether `people` have nothing left to do of a chore on a day: each has done it, or it was up for grabs and someone has. */
export function isDoneBy(chore: Pick<Chore, 'id' | 'versions'>, completions: readonly ChoreCompletion[], day: Day, people: readonly string[]): boolean {
    const done = completions.filter((completion) => completion.choreId === chore.id && completion.dateDue === day && isDone(completion));
    if (termsOn(chore, day).isUpForGrabs) return done.length > 0;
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
        const terms = termsOn(chore, day);
        if (terms.rewardType === 'fixed') continue;
        const weight = Number(terms.weight || 0);
        if (!Number.isFinite(weight) || weight === 0) continue;
        const done = doneByChore.get(chore.id) ?? [];
        const assigned = assigneesOn(chore, date);

        if (terms.isUpForGrabs) {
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
export function lastOccurrence(chore: Scheduled): Date | null {
    const stretches = stretchesOf(chore.versions);
    for (let index = stretches.length - 1; index >= 0; index -= 1) {
        const stretch = stretches[index]!;
        if (stretch.terms.isEnded) continue;
        const repeat = repeatOf(chore, stretch);
        const lastDay = lastDayOf(chore, stretch);
        const from = index === 0 ? repeat.startDate : stretch.from;
        const rule = ruleOf(repeat);
        if (!lastDay && rule && !/(^|;)(COUNT|UNTIL)=/i.test(rule)) return null;
        const set = occurrenceSet(repeat);
        const last = set ? (lastDay ? set.before(dayToDate(lastDay), true) : (set.all().pop() ?? null)) : rule ? null : toUtcDay(repeat.startDate);
        if (last && dayKey(last) >= from && (!lastDay || dayKey(last) <= lastDay)) return toUtcDay(last);
    }
    return null;
}

/** The first day after `date`, or from it when `inclusive`, that a chore falls due; `null` when it never does again. */
export function nextOccurrence(chore: Scheduled, date: Date, inclusive = false): Date | null {
    const earliest = inclusive ? dayKey(date) : addDays(dayKey(date), 1);
    let index = -1;
    for (const stretch of stretchesOf(chore.versions)) {
        index += 1;
        if (stretch.terms.isEnded) continue;
        const lastDay = lastDayOf(chore, stretch);
        const from = index > 0 && stretch.from > earliest ? stretch.from : earliest;
        if (lastDay && lastDay < from) continue;
        const repeat = repeatOf(chore, stretch);
        const set = occurrenceSet(repeat);
        const next = set ? set.after(dayToDate(from), true) : !ruleOf(repeat) && repeat.startDate >= from ? toUtcDay(repeat.startDate) : null;
        if (next && (!lastDay || dayKey(next) <= lastDay)) return toUtcDay(next);
    }
    return null;
}

/** The first day a chore ever falls due. */
export const firstOccurrence = (chore: Scheduled): Date | null => nextOccurrence(chore, dayToDate(choreStart(chore)), true);
