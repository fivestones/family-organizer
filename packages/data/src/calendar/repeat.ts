import { weekdayOf } from '../chores/family-day';
import type { Day } from '../chores/types';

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
