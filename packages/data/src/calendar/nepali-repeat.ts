import { addDays, dayToDate } from '../chores/family-day';
import type { Day } from '../chores/types';
import { dayOf } from './clock';
import { nepaliMonthLength, readNepali, toNepaliDay, writeNepali, type KeptNepali, type NepaliCalendar } from './nepali';
import { plainRule } from './repeat';

// The dates of an event that keeps to a Nepali date. One that repeats does so every so many Nepali months or years, on
// the date it began on. In a month too short to have that date it is on the 1st of the next. One that keeps to the last
// day of the month is on that, however many days there are.

/** How many Nepali months apart its dates are: 12 for every year. */
export interface NepaliRepeat {
    months: number;
    count?: number | null;
}

/**
 * How an event with this rule repeats when it keeps to a Nepali date. `null` for one that cannot: every so many days or
 * weeks is the same in any calendar, and a weekday or a date in the rule is a Gregorian one's.
 */
export function nepaliRepeatOf(rrule: string): NepaliRepeat | null {
    const parts = new Map(
        rrule
            .trim()
            .replace(/^RRULE:/i, '')
            .toUpperCase()
            .split(';')
            .filter(Boolean)
            .map((part) => part.split('=') as [string, string])
    );
    const months = { MONTHLY: 1, YEARLY: 12 }[parts.get('FREQ') ?? ''];
    if (!months || Array.from(parts.keys()).some((name) => name.startsWith('BY'))) return null;
    return { months: months * Math.max(1, Number(parts.get('INTERVAL')) || 1), count: Number(parts.get('COUNT')) || null };
}

/** Whether an event that repeats so, or not at all, can keep to a Nepali date. */
export const canKeepNepali = (rrule: string | null): boolean => !rrule || nepaliRepeatOf(rrule) !== null;

/** How an event on some day could keep to its Nepali date. */
export interface NepaliKeeping {
    /** Its rule, less what only names its Gregorian date. */
    rrule: string | null;
    /** By the date, and as the last day of its month where it is that. */
    date: string;
    last: string | null;
}

/**
 * How an event on `day` can keep to its Nepali date. `held` is the one it has if it is still on that day, which is the
 * 32nd of the month before for one that a month with 31 put on the 1st. `null` for an event that cannot, such as every week.
 */
export function keepingNepali(rrule: string | null, day: Day, held?: string | null): NepaliKeeping | null {
    const rule = rrule ? plainRule(rrule, day) : null;
    const nepali = toNepaliDay(day);
    if (!nepali || !canKeepNepali(rule)) return null;
    const isLast = nepaliMonthLength(nepali.year, nepali.month) === nepali.date;
    return { rrule: rule, date: held && readNepali(held)?.date !== 'last' ? held : writeNepali(nepali), last: isLast ? writeNepali({ ...nepali, date: 'last' }) : null };
}

export const monthOf = ({ year, month }: Pick<KeptNepali, 'year' | 'month'>) => year * 12 + month;
/** The same date so many months on, whether or not that month has it. */
export function nepaliMonthsOn({ date, ...nepali }: KeptNepali, by: number): KeptNepali {
    const month = monthOf(nepali) + by;
    return { year: Math.floor(month / 12), month: month % 12, date };
}

/**
 * Which date an event that keeps to one like `held` is on with `day`: that date of the month the day is in, or of the
 * one before, when that is too short for it. The day's own for an event that was put on another.
 */
export function keptOn(day: Day, held: KeptNepali, calendar: NepaliCalendar): KeptNepali | null {
    const nepali = calendar.toNepali(day);
    const kept = nepali && [0, -1].map((by) => nepaliMonthsOn({ ...nepali, date: held.date }, by)).find((date) => calendar.keeping(date) === day);
    return kept ?? nepali;
}

/** Its dates between two, soonest first, each with which of them all it is, counted from 0. */
export function nepaliDatesOf(start: KeptNepali, { months, count }: NepaliRepeat, calendar: NepaliCalendar, from: Day, to: Day): Array<{ index: number; day: Day }> {
    const found: Array<{ index: number; day: Day }> = [];
    const begins = calendar.keeping(start);
    if (begins === null || begins > to) return found;
    const near = from > begins ? calendar.toNepali(from) : start;
    if (near === null) return found;
    for (let index = Math.max(0, Math.floor((monthOf(near) - monthOf(start)) / months) - 1); !count || index < count; index += 1) {
        const day = calendar.keeping(nepaliMonthsOn(start, index * months));
        if (day === null || day > to) break;
        if (day >= from) found.push({ index, day });
    }
    return found;
}

/** The same in the terms of an event's rule: on its clock, as though that were UTC, from `start` to its last date. */
export function nepaliDates(nepali: KeptNepali, repeat: NepaliRepeat, start: Date, until: Date | null, calendar: NepaliCalendar) {
    const time = start.getTime() - dayToDate(dayOf(start)).getTime();
    return {
        between(from: Date, to: Date): Date[] {
            const last = until && until < to ? until : to;
            return nepaliDatesOf(nepali, repeat, calendar, addDays(dayOf(from), -1), addDays(dayOf(last), 1))
                .map(({ day }) => new Date(dayToDate(day).getTime() + time))
                .filter((date) => date >= from && date <= last);
        },
    };
}

/** The Nepali date a day is on, as an event keeps it. */
export function nepaliStartOn(day: Day, calendar: NepaliCalendar): string | null {
    const nepali = calendar.toNepali(day);
    return nepali && writeNepali(nepali);
}

/** The day an event's date is on once the calendar has been corrected. `held` is the Nepali date the event keeps to. */
export function correctedDay(day: Day, held: KeptNepali, before: NepaliCalendar, after: NepaliCalendar): Day {
    const kept = keptOn(day, held, before);
    return (kept && after.keeping(kept)) ?? day;
}
