import { RRule, RRuleSet } from 'rrule';
import { addDays, dayToDate } from './family-day';
import type { Chore, ChoreTerms, Day } from './types';
import { choreStart, stretchesOf, type Scheduled, type Stretch } from './versions';

// When a chore falls due.
//
// Each of a chore's days is worked out from the version of it in force that day. With no rule it is due once, on its
// start day. With one it is due on each day the rule gives, less its left-out days and any it is paused or ended for.
// A day a parent has called off is not due either, but its turn still belongs to someone (turns.ts), so the days are
// worked out first with those in them: `planned` in a name says so.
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

/** Whether a parent has called a chore off for a day. */
export const isSkipped = (chore: Pick<Chore, 'skips'>, day: Day) => chore.skips?.some((skip) => skip.day === day) ?? false;

/** The days between two dates, both included, that a chore falls due. */
export function occurrencesBetween(chore: Scheduled, start: Date, end: Date): Date[] {
    const days = plannedBetween(chore, start, end);
    return chore.skips?.length ? days.filter((day) => !isSkipped(chore, dayKey(day))) : days;
}

/** The days between two dates, both included, that a chore falls due or would have but for being called off. */
export function plannedBetween(chore: Scheduled, start: Date, end: Date): Date[] {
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
        if (last && dayKey(last) >= from && (!lastDay || dayKey(last) <= lastDay)) {
            if (!isSkipped(chore, dayKey(last))) return toUtcDay(last);
            return occurrencesBetween(chore, dayToDate(choreStart(chore)), last).pop() ?? null;
        }
    }
    return null;
}

/** The first day after `date`, or from it when `inclusive`, that a chore falls due; `null` when it never does again. */
export function nextOccurrence(chore: Scheduled, date: Date, inclusive = false): Date | null {
    let next = nextPlanned(chore, date, inclusive);
    while (next && isSkipped(chore, dayKey(next))) next = nextPlanned(chore, next);
    return next;
}

/** The day to show a chore on where none was asked for: the next it is due, from today, or else the last it was. */
export function dayToShow(chore: Scheduled, today: Day): Day {
    const day = nextOccurrence(chore, dayToDate(today), true) ?? lastOccurrence(chore);
    return day ? dayKey(day) : choreStart(chore);
}

/** The same, counting a day that has been called off. */
export function nextPlanned(chore: Scheduled, date: Date, inclusive = false): Date | null {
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
