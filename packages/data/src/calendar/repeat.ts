import { weekdayOf } from '../chores/family-day';
import type { Day } from '../chores/types';
import { dayOf, readWritten } from './clock';

// How an event is to repeat, for a form or someone's words to say, and the rule that an event keeps for it.

const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

export interface Repeat {
    freq: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
    /** 2 for every other one. */
    interval: number;
    /** 0 for Sunday to 6 for Saturday. A week with none named is on the day the event starts. */
    weekdays?: number[];
    /** With one weekday, which one in the month: 1 for its first, -1 for its last. */
    place?: number;
    /** The date in the month, or -1 for its last day. */
    monthDay?: number;
    /** The last day it can be on. */
    until?: Day;
    count?: number;
}

/** The rule for an event that starts on `start`. One that ends on a day runs through the whole of it, whatever its time. */
export function ruleOf({ freq, interval, weekdays, place, monthDay, until, count }: Repeat, start: Day): string {
    const days = freq === 'WEEKLY' && !weekdays?.length ? [weekdayOf(start)] : weekdays;
    return [
        `FREQ=${freq}`,
        interval > 1 ? `INTERVAL=${interval}` : null,
        monthDay === undefined ? null : `BYMONTHDAY=${monthDay}`,
        days?.length ? `BYDAY=${days.map((day) => `${place ?? ''}${WEEKDAYS[day]}`).join(',')}` : null,
        until ? `UNTIL=${until.replace(/-/g, '')}` : count ? `COUNT=${count}` : null,
    ]
        .filter(Boolean)
        .join(';');
}

/** The ways to repeat that a form offers by name. */
export type CommonRepeat = 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'yearly';
const COMMON: Record<CommonRepeat, Repeat> = {
    daily: { freq: 'DAILY', interval: 1 },
    weekly: { freq: 'WEEKLY', interval: 1 },
    biweekly: { freq: 'WEEKLY', interval: 2 },
    monthly: { freq: 'MONTHLY', interval: 1 },
    yearly: { freq: 'YEARLY', interval: 1 },
};
export const COMMON_REPEATS = Object.keys(COMMON) as CommonRepeat[];
export const commonRule = (name: CommonRepeat, start: Day): string => ruleOf(COMMON[name], start);

const partsOf = (rule: string): string[] => rule.trim().replace(/^RRULE:/i, '').toUpperCase().split(';').filter(Boolean);
const isEnd = (part: string) => part.startsWith('UNTIL=') || part.startsWith('COUNT=');

/** Which of those a rule is, for an event on `start` and whatever its end. `null` for any other. */
export function commonRepeatOf(rule: string, start: Day): CommonRepeat | null {
    // These only say again what the event's own day does.
    const said = [`BYDAY=${WEEKDAYS[weekdayOf(start)]}`, `BYMONTHDAY=${Number(start.slice(8))}`, 'INTERVAL=1'];
    const pattern = (parts: string[]) => parts.filter((part) => !isEnd(part) && !part.startsWith('WKST=')).sort().join(';');
    const parts = partsOf(rule);
    const isWeekly = parts.includes('FREQ=WEEKLY');
    const isMonthly = parts.includes('FREQ=MONTHLY');
    const left = pattern(parts.filter((part) => part !== said[2] && !(isWeekly && part === said[0]) && !(isMonthly && part === said[1])));
    return COMMON_REPEATS.find((name) => pattern(partsOf(commonRule(name, start)).filter((part) => part !== said[0])) === left) ?? null;
}

/**
 * A rule without what only says again what the event's own day does: every month, for one on the 15th that is on the 15th
 * of every month. Any other is given back as it is.
 */
export function plainRule(rule: string, start: Day): string {
    const own = [`BYMONTH=${Number(start.slice(5, 7))}`, `BYMONTHDAY=${Number(start.slice(8))}`];
    const parts = partsOf(rule);
    if (parts.includes('FREQ=YEARLY')) return parts.filter((part) => !own.includes(part) || !parts.includes(own[1]!)).join(';');
    return parts.includes('FREQ=MONTHLY') ? parts.filter((part) => part !== own[1]).join(';') : rule;
}

/** The last day a rule can give, or `null` when it names none. */
export function untilOf(rule: string, zone: string | null = null): Day | null {
    const written = partsOf(rule).find((part) => part.startsWith('UNTIL='))?.slice(6);
    const last = written ? readWritten(written, zone) : null;
    return last && dayOf(last.clock);
}

/** The rule with this for its last day, or with no end. */
export const withUntil = (rule: string, until: Day | null): string => [...partsOf(rule).filter((part) => !isEnd(part)), ...(until ? [`UNTIL=${until.replace(/-/g, '')}`] : [])].join(';');
