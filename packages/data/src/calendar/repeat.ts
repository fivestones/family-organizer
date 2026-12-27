import { weekdayOf } from '../chores/family-day';
import type { Day } from '../chores/types';
import { dayOf, readWritten } from './clock';

// How an event is to repeat, for a form or someone's words to say, and the rule that an event keeps for it.

/** As a rule writes them, from Sunday. */
export const WEEKDAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const WEEKDAYS = WEEKDAY_CODES;

export interface Repeat {
    freq: 'HOURLY' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
    /** 2 for every other one. */
    interval: number;
    /** 0 for Sunday to 6 for Saturday. A week with none named is on the day the event starts. */
    weekdays?: number[];
    /** Which of the weekday in the month: 1 for its first, -1 for its last. With more than one weekday, which day that is any of them. */
    places?: number[];
    /** The dates in the month, with -1 for its last day. */
    monthDays?: number[];
    /** In every year, the one month it is in, from 1. */
    month?: number;
    /** The times it is at on each of its days, in minutes, all as far past the hour. */
    times?: number[];
    /** The last day it can be on. */
    until?: Day;
    count?: number;
}

/** The rule for an event that starts on `start`. One that ends on a day runs through the whole of it, whatever its time. */
export function ruleOf({ freq, interval, weekdays, places, monthDays, month, times, until, count }: Repeat, start: Day): string {
    const days = freq === 'WEEKLY' && !weekdays?.length ? [weekdayOf(start)] : weekdays;
    const isAnyOf = Boolean(places && days && days.length > 1);
    return [
        `FREQ=${freq}`,
        interval > 1 ? `INTERVAL=${interval}` : null,
        month === undefined ? null : `BYMONTH=${month}`,
        monthDays?.length ? `BYMONTHDAY=${monthDays.join(',')}` : null,
        days?.length ? `BYDAY=${days.flatMap((day) => (isAnyOf ? [''] : (places ?? [''])).map((place) => `${place}${WEEKDAYS[day]}`)).join(',')}` : null,
        isAnyOf ? `BYSETPOS=${places!.join(',')}` : null,
        times?.length ? `BYHOUR=${times.map((time) => Math.floor(time / 60)).join(',')};BYMINUTE=${times[0]! % 60}` : null,
        until ? `UNTIL=${until.replace(/-/g, '')}` : count ? `COUNT=${count}` : null,
    ]
        .filter(Boolean)
        .join(';');
}

/** Which of its weekday in the month a day is: 1 for the first. The fifth is the last, as not every month has as many. */
export function placeInMonth(day: Day): number {
    const place = Math.ceil(Number(day.slice(8)) / 7);
    return place === 5 ? -1 : place;
}

/** The ways to repeat that a form offers by name. `monthlyOn` is on the day's weekday: every third Saturday. */
export type CommonRepeat = 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'monthlyOn' | 'yearly';
const COMMON: Record<CommonRepeat, (start: Day) => Repeat> = {
    daily: () => ({ freq: 'DAILY', interval: 1 }),
    weekly: () => ({ freq: 'WEEKLY', interval: 1 }),
    biweekly: () => ({ freq: 'WEEKLY', interval: 2 }),
    monthly: () => ({ freq: 'MONTHLY', interval: 1 }),
    monthlyOn: (start) => ({ freq: 'MONTHLY', interval: 1, weekdays: [weekdayOf(start)], places: [placeInMonth(start)] }),
    yearly: () => ({ freq: 'YEARLY', interval: 1 }),
};
export const COMMON_REPEATS = Object.keys(COMMON) as CommonRepeat[];
export const commonRule = (name: CommonRepeat, start: Day): string => ruleOf(COMMON[name](start), start);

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

/** Whether a rule can have an event more than once on a day. */
export function happensOften(rule: string | null | undefined): boolean {
    const parts = partsOf(rule ?? '');
    return parts.some((part) => /^FREQ=(?:HOURLY|MINUTELY|SECONDLY)$|^BY(?:HOUR|MINUTE|SECOND)=\d+,/.test(part));
}

/** A rule with the times of day that it names so many minutes later. */
export function withTimesMoved(rule: string, by: number): string {
    const parts = partsOf(rule);
    const list = (name: string) => parts.find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1).split(',').map(Number);
    const [hours, minutes = [0]] = [list('BYHOUR'), list('BYMINUTE')];
    if (!hours || minutes.length > 1 || by === 0) return rule;
    const times = hours.map((hour) => (((hour * 60 + minutes[0]! + by) % 1440) + 1440) % 1440).sort((left, right) => left - right);
    const moved = [`BYHOUR=${times.map((time) => Math.floor(time / 60)).join(',')}`, `BYMINUTE=${Math.round(times[0]! % 60)}`];
    return parts.flatMap((part) => (part.startsWith('BYHOUR=') ? moved : part.startsWith('BYMINUTE=') ? [] : [part])).join(';');
}

/** The rule for an event that is on all day, which can have it only once on each. */
export const onceADay = (rule: string): string =>
    !happensOften(rule)
        ? rule
        : partsOf(rule)
              .filter((part) => !/^BY(?:HOUR|MINUTE|SECOND)=/.test(part) && !(part.startsWith('INTERVAL=') && /FREQ=(?:HOURLY|MINUTELY|SECONDLY)/i.test(rule)))
              .map((part) => (/^FREQ=(?:HOURLY|MINUTELY|SECONDLY)$/.test(part) ? 'FREQ=DAILY' : part))
              .join(';');

/** The last day a rule can give, or `null` when it names none. */
export function untilOf(rule: string, zone: string | null = null): Day | null {
    const written = partsOf(rule).find((part) => part.startsWith('UNTIL='))?.slice(6);
    const last = written ? readWritten(written, zone) : null;
    return last && dayOf(last.clock);
}

/** The rule with this for its last day, or with no end. */
export const withUntil = (rule: string, until: Day | null): string => [...partsOf(rule).filter((part) => !isEnd(part)), ...(until ? [`UNTIL=${until.replace(/-/g, '')}`] : [])].join(';');
