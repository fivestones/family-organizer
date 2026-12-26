import { getDayBoundaryMinute, type SharedScheduleSettings } from '@family-organizer/shared-core';
import type { Day } from './types';

// The family's calendar.
//
// A day is a `YYYY-MM-DD` key and nothing else: a chore's due day, a payday, the day a screen shows. Arithmetic on
// days is done at UTC midnight, where every day is 24 hours long, so a clock change never skips or repeats one, and a
// day is written out in UTC for the same reason. Only an instant, such as when a chore was checked off, belongs
// to a clock.
//
// Today is the family's own: the date on the household's clock, in its time zone, until the family day boundary has
// passed, which keeps it on yesterday through the small hours. A household that has not confirmed a zone uses the
// zone of the device it is looked at on, as it always has. The server reads the same settings and gets the same day.

const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

/** Whether a value is a real `YYYY-MM-DD` date. */
export function isDay(value: unknown): value is Day {
    if (typeof value !== 'string') return false;
    const match = DAY_PATTERN.exec(value);
    if (!match) return false;
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    return date.toISOString().slice(0, 10) === value;
}

/** A day at UTC midnight. */
export function dayToDate(day: Day): Date {
    return new Date(`${day}T00:00:00Z`);
}

/** The day a date falls on in UTC: the inverse of `dayToDate`. */
export function dateToDay(date: Date): Day {
    return new Date(Math.floor(date.getTime() / DAY_MS) * DAY_MS).toISOString().slice(0, 10);
}

/** A day `count` days after another, or before it when `count` is negative. */
export function addDays(day: Day, count: number): Day {
    return dateToDay(new Date(dayToDate(day).getTime() + count * DAY_MS));
}

/** Days from one day to another: positive when `to` is later. */
export function daysBetween(from: Day, to: Day): number {
    return Math.round((dayToDate(to).getTime() - dayToDate(from).getTime()) / DAY_MS);
}

/** 0 for Sunday to 6 for Saturday. */
export function weekdayOf(day: Day): number {
    return dayToDate(day).getUTCDay();
}

/**
 * A day written out for people, as the date it is, never the evening before it. What the names below are made with. A
 * screen uses those, so that a day reads the same wherever it is written.
 */
export function formatDay(day: Day, options: Intl.DateTimeFormatOptions, locale?: string): string {
    return dayToDate(day).toLocaleDateString(locale, { ...options, timeZone: 'UTC' });
}

/** How much room a day's name has: the day spelled out where there is room for it, short where space is tight. */
export type DayNameLength = 'full' | 'short';

export interface DayNameOptions {
    /** The family's today, which says which year needs no saying. Without it, the date on this device's clock. */
    today?: Day | null;
    /** For a test. A screen leaves it out and gets the way the device's own region writes a day. */
    locale?: string;
}

/**
 * The one way the app writes a day: "Monday, March 1" in full and "Mon, Mar 1" where space is tight, in the order and
 * the words of the device's region. A day outside the family's current year says its year too.
 */
export function dayName(day: Day, length: DayNameLength, { today, locale }: DayNameOptions = {}): string {
    const thisYear = (today ?? wallClock(new Date()).day).slice(0, 4);
    return formatDay(
        day,
        {
            weekday: length === 'full' ? 'long' : 'short',
            month: length === 'full' ? 'long' : 'short',
            day: 'numeric',
            ...(day.slice(0, 4) === thisYear ? {} : { year: 'numeric' }),
        },
        locale
    );
}

/** A run of days: "Mon, Mar 1 to Sun, Mar 28", or its one day. */
export function daySpanName(first: Day, last: Day, length: DayNameLength, options?: DayNameOptions): string {
    return first === last ? dayName(first, length, options) : `${dayName(first, length, options)} to ${dayName(last, length, options)}`;
}

/** A weekday alone, where the date is already plain or does not matter: "Monday" or "Mon". */
export function weekdayName(day: Day, length: DayNameLength, locale?: string): string {
    return formatDay(day, { weekday: length === 'full' ? 'long' : 'short' }, locale);
}

/** A date alone, where its weekday is written beside it: "Mar 1". */
export function monthDayName(day: Day, locale?: string): string {
    return formatDay(day, { month: 'short', day: 'numeric' }, locale);
}

/** The month a day is in: "March 2027", or "Mar" beside a date that is already plain. */
export function monthName(day: Day, length: DayNameLength, locale?: string): string {
    return formatDay(day, length === 'full' ? { month: 'long', year: 'numeric' } : { month: 'short' }, locale);
}

/** When something happened, or is to. */
export type Moment = Date | string | number | null | undefined;

function momentDate(moment: Moment): Date | null {
    if (moment === null || moment === undefined || moment === '') return null;
    const date = new Date(moment);
    return Number.isNaN(date.getTime()) ? null : date;
}

/** The day a moment falls on, on this device's clock: "Mon, Mar 1". Empty for no moment. */
export function momentDayName(moment: Moment, length: DayNameLength, options?: DayNameOptions): string {
    const date = momentDate(moment);
    return date ? dayName(wallClock(date).day, length, options) : '';
}

/** The day and the time of a moment, on this device's clock: "Mon, Mar 1, 3:12 PM". Empty for no moment. */
export function momentName(moment: Moment, length: DayNameLength, options?: DayNameOptions): string {
    const date = momentDate(moment);
    if (!date) return '';
    return `${momentDayName(date, length, options)}, ${date.toLocaleTimeString(options?.locale, { hour: 'numeric', minute: '2-digit' })}`;
}

/** Whether a value names a time zone this engine knows, such as `America/Chicago`. */
export function isTimeZone(value: unknown): value is string {
    if (typeof value !== 'string' || value.trim() === '') return false;
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: value });
        return true;
    } catch {
        return false;
    }
}

/** The time zone of the device this runs on, if it says. */
export function deviceTimeZone(): string | null {
    try {
        const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        return isTimeZone(zone) ? zone : null;
    } catch {
        return null;
    }
}

const clocks = new Map<string, Intl.DateTimeFormat>();

function clockIn(timeZone: string): Intl.DateTimeFormat {
    let clock = clocks.get(timeZone);
    if (!clock) {
        clock = new Intl.DateTimeFormat('en-US', {
            timeZone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
        });
        clocks.set(timeZone, clock);
    }
    return clock;
}

/** The date and minute of the day an instant shows on a clock in a zone, or on this device's clock. */
export function wallClock(instant: Date, timeZone?: string | null): { day: Day; minute: number } {
    if (!timeZone || !(clocks.has(timeZone) || isTimeZone(timeZone))) {
        const day = `${instant.getFullYear()}-${String(instant.getMonth() + 1).padStart(2, '0')}-${String(instant.getDate()).padStart(2, '0')}`;
        return { day, minute: instant.getHours() * 60 + instant.getMinutes() };
    }
    const parts: Record<string, string> = {};
    for (const part of clockIn(timeZone).formatToParts(instant)) parts[part.type] = part.value;
    // Some engines write midnight as hour 24 even in a 23-hour cycle.
    const hour = Number(parts.hour) % 24;
    return { day: `${parts.year}-${parts.month}-${parts.day}`, minute: hour * 60 + Number(parts.minute) };
}

/** The family's today at an instant: its date in the household's zone, held on the day before until the boundary. */
export function familyDay(now: Date, schedule?: SharedScheduleSettings | null, timeZone?: string | null): Day {
    const { day, minute } = wallClock(now, timeZone);
    return minute < getDayBoundaryMinute(schedule) ? addDays(day, -1) : day;
}
