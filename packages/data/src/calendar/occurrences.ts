import { RRule } from 'rrule';
import { addDays, daySpanName, dayToDate, daysBetween, momentName, wallClock } from '../chores/family-day';
import type { Day } from '../chores/types';
import { clockAt, DAY_MS, dayOf, momentAt, readWritten, zoneOf, type Written } from './clock';
import { nepaliCalendar, readNepali, writeNepali } from './nepali';
import { keptOn, nepaliDates, nepaliRepeatOf } from './nepali-repeat';
import { happensOften, onceADay } from './repeat';
import { isRemovedElsewhere, type CalendarItem } from './types';

// When a repeating event happens.
//
// A repeating event is one row with a rule. Its dates are those the rule gives, with its own first one and any added
// to it, less any taken out of it and any that has an event of its own: one moved or changed alone, or called off.
//
// A rule is worked out on the clock of the event's own time zone, so that a lesson at 4 PM stays at 4 PM when the
// clocks change, and a Saturday one stays on Saturday where that is still Friday in UTC. To the rule that clock is
// UTC: its 4 PM is 16:00Z, turned into the moment it stands for only once the rule has given its dates.
//
// One that keeps to a Nepali date is on that date of the Nepali month or year instead (nepali-repeat.ts).

/** What an event says about when it happens. A row being edited may still leave some of it out. */
export type Timed = Pick<CalendarItem, 'id' | 'startDate' | 'endDate' | 'isAllDay'> &
    Partial<{ [Field in 'timeZone' | 'nepaliStart' | 'rrule' | 'recurringEventId' | 'recurrenceId' | 'sourceType' | 'sourceSyncStatus' | 'status']: CalendarItem[Field] }> & {
        rdates?: readonly string[] | null;
        exdates?: readonly string[] | null;
    };

const writtenIn = (dates: readonly string[] | null | undefined, zone: string | null) =>
    (dates ?? []).map((date) => readWritten(date, zone)).filter((date): date is Written => date !== null);

/** For each repeating event, which of its dates an event of its own stands for, as they were written. */
export type ReplacedDates = Map<string, string[]>;

/**
 * Reads which dates of each repeating event have an event of their own, from every event there is. One Apple has since
 * called off counts, so that its date is not shown; one taken off that calendar does not, since the rule holds again.
 */
export function replacedDates(items: readonly Timed[]): ReplacedDates {
    const replaced: ReplacedDates = new Map();
    for (const item of items) {
        if (!item.recurringEventId || !item.recurrenceId || item.rrule) continue;
        if (item.sourceType === 'apple-caldav' && item.sourceSyncStatus === 'deleted-remote') continue;
        const dates = replaced.get(item.recurringEventId);
        if (dates) dates.push(item.recurrenceId);
        else replaced.set(item.recurringEventId, [item.recurrenceId]);
    }
    return replaced;
}

/** One date of an event: the event itself, with that date for its start and end. */
export type Occurrence<Item> = Item & {
    /** Names this one date of this one event. */
    occurrenceKey: string;
};

const startOfDay = (day: Day) => new Date(`${day}T00:00:00`);

/** Whether an event falls at least partly between two moments. An all-day one is on this device's days. */
function isWithin({ isAllDay, startDate, endDate }: Timed, from: Date, to: Date): boolean {
    const startsAt = isAllDay ? startOfDay(startDate) : new Date(startDate);
    const endsAt = isAllDay ? startOfDay(endDate > startDate ? endDate : addDays(startDate, 1)) : new Date(endDate);
    return startsAt <= to && (endsAt > from || startsAt >= from);
}

/** The event's rule, its dates counted on the event's own clock. `null` when it cannot be read. */
export function readRule(item: Timed, start: Date, zone: string | null): RRule | null {
    const written = (item.rrule ?? '').trim().replace(/^RRULE:/i, '');
    const text = item.isAllDay ? onceADay(written) : written;
    const until = /UNTIL=(\d{8})([^;]*)/i.exec(text);
    try {
        const options = RRule.parseString(text);
        if (until) {
            const [, day = '', time] = until;
            // A rule that ends on a date runs through the whole of it, and an all-day event knows nothing smaller.
            const last = readWritten(item.isAllDay || !time ? day : day + time, zone);
            if (last) options.until = last.isDay ? new Date(last.clock.getTime() + DAY_MS - 1) : last.clock;
        }
        return new RRule({ ...options, dtstart: start });
    } catch {
        return null;
    }
}

/** What gives a repeating event its dates, on its own clock. */
export interface Dates {
    between(from: Date, to: Date, isInclusive?: boolean): Date[];
}
/** The dates its rule gives, or those of the Nepali date it keeps to. `null` when its rule cannot be read. */
export function readDates(item: Timed, start: Date, zone: string | null, calendar = nepaliCalendar()): Dates | null {
    const rule = readRule(item, start, zone);
    const nepali = readNepali(item.nepaliStart);
    const repeat = rule && nepali && nepaliRepeatOf(item.rrule ?? '');
    return repeat ? nepaliDates(nepali, repeat, start, rule.options.until ?? null, calendar) : rule;
}

/**
 * The dates of one event that fall at least partly between two moments, soonest first. An event that does not repeat
 * has its one.
 */
export function occurrencesOf<Item extends Timed>(item: Item, replaced: ReplacedDates, from: Date, to: Date): Occurrence<Item>[] {
    if (!item.rrule) return isWithin(item, from, to) ? [{ ...item, occurrenceKey: item.id }] : [];

    const zone = item.isAllDay ? null : zoneOf(item);
    const start = item.isAllDay ? dayToDate(item.startDate) : clockAt(new Date(item.startDate), zone);
    const length = item.isAllDay ? Math.max(1, daysBetween(item.startDate, item.endDate)) * DAY_MS : Math.max(0, new Date(item.endDate).getTime() - new Date(item.startDate).getTime());
    const dates = readDates(item, start, zone);
    /** Which Nepali date each is, for one that keeps to its own. */
    const held = readNepali(item.nepaliStart);
    const nepaliOn = (day: Day) => {
        const kept = held && keptOn(day, held, nepaliCalendar());
        return kept && writeNepali(kept);
    };

    // Its own first date always counts, whether or not the rule gives it. A day either side of the window leaves room
    // for the clocks changing within it.
    const starts = new Set([start.getTime()]);
    const given = dates?.between(new Date(clockAt(from, zone).getTime() - length - DAY_MS), new Date(clockAt(to, zone).getTime() + DAY_MS), true);
    for (const date of given ?? []) starts.add(date.getTime());
    // An added date with no time is at the event's own.
    for (const { clock, isDay } of writtenIn(item.rdates, zone)) starts.add(isDay || item.isAllDay ? dayToDate(dayOf(clock)).getTime() + (start.getTime() % DAY_MS) : clock.getTime());

    // One that is on several times a day is taken out by the time, and any other by the day.
    const isOften = !item.isAllDay && happensOften(item.rrule);
    const without = new Set([...writtenIn(item.exdates, zone), ...writtenIn(replaced.get(item.id), zone)].map(({ clock, isDay }) => (isOften && !isDay ? clock.getTime() : dayOf(clock))));

    return Array.from(starts)
        .sort((left, right) => left - right)
        .filter((time) => !without.has(dayOf(new Date(time))) && !without.has(time))
        .map((time) => {
            const clock = new Date(time);
            const nepali = held ? { nepaliStart: nepaliOn(dayOf(clock)) } : null;
            if (item.isAllDay) return { ...item, ...nepali, startDate: dayOf(clock), endDate: addDays(dayOf(clock), length / DAY_MS), occurrenceKey: `${item.id}:${dayOf(clock)}` };
            const startsAt = time === start.getTime() ? new Date(item.startDate) : momentAt(clock, zone);
            return { ...item, ...nepali, startDate: startsAt.toISOString(), endDate: new Date(startsAt.getTime() + length).toISOString(), occurrenceKey: `${item.id}:${startsAt.toISOString()}` };
        })
        .filter((occurrence) => isWithin(occurrence, from, to));
}

/**
 * Which of a repeating event's dates an item is, on the event's own clock: one its rule gives, or one that has an event of
 * its own, wherever that has been moved to. `null` for an event that happens once. `series` is the repeating event, for an
 * item that is an event of its own.
 */
export function dateOf(item: Timed, series?: Timed | null): Day | null {
    if (item.recurringEventId && item.recurrenceId && !item.rrule) {
        const whole = series ?? item;
        const replaced = readWritten(item.recurrenceId, whole.isAllDay ? null : zoneOf(whole));
        return replaced && dayOf(replaced.clock);
    }
    return item.rrule ? startsOn(item) : null;
}
/** The day an event starts, on its own clock. */
const startsOn = (item: Timed): Day => (item.isAllDay ? item.startDate : dayOf(clockAt(new Date(item.startDate), zoneOf(item))));

/** An event on one of its dates, as it is then: as that date was changed, or as its rule has it. `null` when it is not on. */
export function eventOnDate<Item extends Timed>(series: Item, day: Day, items: readonly Item[]): Item | null {
    const isKept = (item: Item) => !(item.sourceType === 'apple-caldav' && item.sourceSyncStatus === 'deleted-remote');
    const own = items.find((item) => item.recurringEventId === series.id && !item.rrule && isKept(item) && dateOf(item, series) === day);
    if (own) return shown([own])[0] ?? null;
    if (!series.rrule) return startsOn(series) === day ? series : null;
    // Two days either side reach the date whichever clock the event is on.
    const found = occurrencesOf(series, replacedDates(items), startOfDay(addDays(day, -2)), startOfDay(addDays(day, 3)));
    return found.find((occurrence) => dateOf(occurrence) === day) ?? null;
}

/** The first and last day an event is on, on this device's clock. One that ends at midnight is not on the day that begins there. */
export function daysOfEvent(event: Timed): [first: Day, last: Day] {
    if (event.isAllDay) return [event.startDate, event.endDate > event.startDate ? addDays(event.endDate, -1) : event.startDate];
    const start = new Date(event.startDate);
    return [wallClock(start).day, wallClock(new Date(Math.max(start.getTime(), new Date(event.endDate).getTime() - 1))).day];
}

/** When an event starts, short enough for a label on it: "Mon, Mar 1", with the time of one that has a time. */
export function whenIs(event: Timed, today?: Day): string {
    const [first, last] = daysOfEvent(event);
    return event.isAllDay ? daySpanName(first, last, 'short', { today }) : momentName(event.startDate, 'short', { today });
}

/** An event as it is to be shown: on one of its dates, or, where none was asked for, on its next. `shown` is `null` when it is not on then. */
export function eventToShow<Item extends Timed>(items: readonly Item[], id: string, day: Day | null | undefined, today: Day): { series: Item; shown: Item | null } | null {
    const series = items.find((item) => item.id === id);
    if (!series) return null;
    const all = items.filter((item) => item === series || item.recurringEventId === id);
    return { series, shown: day ? eventOnDate(series, day, all) : comingUp(all, today)[0] ?? series };
}

/** How far ahead the next date of an event that seldom repeats is looked for. */
const YEARS_AHEAD = 5;

/** What is on the calendar at some time during a day, soonest first, less what has been taken off it elsewhere. */
export function eventsOn<Item extends Timed>(items: readonly Item[], day: Day): Occurrence<Item>[] {
    const replaced = replacedDates(items);
    const last = new Date(startOfDay(addDays(day, 1)).getTime() - 1);
    return inOrder(shown(items).flatMap((item) => occurrencesOf(item, replaced, startOfDay(day), last)));
}

/**
 * What is coming up on the calendar from a day on, soonest first, less what has been taken off it elsewhere. An event
 * that does not repeat is there once. One that does is there on each of its dates through the end of the next month,
 * or on its next one when that is later still.
 */
export function comingUp<Item extends Timed>(items: readonly Item[], day: Day): Occurrence<Item>[] {
    const from = startOfDay(day);
    const nextMonthEnds = new Date(from.getFullYear(), from.getMonth() + 2, 1, 0, 0, 0, -1);
    const farAhead = new Date(from.getFullYear() + YEARS_AHEAD, from.getMonth(), from.getDate());
    const replaced = replacedDates(items);
    return inOrder(
        shown(items).flatMap((item) => {
            if (!item.rrule) return isWithin(item, from, new Date(8.64e15)) ? [{ ...item, occurrenceKey: item.id }] : [];
            const soon = occurrencesOf(item, replaced, from, nextMonthEnds);
            return soon.length > 0 ? soon : occurrencesOf(item, replaced, nextMonthEnds, farAhead).slice(0, 1);
        })
    );
}

const shown = <Item extends Timed>(items: readonly Item[]) => items.filter((item) => !isRemovedElsewhere({ sourceType: null, sourceSyncStatus: null, status: 'confirmed', ...item }));

const startsAt = (item: Timed) => (item.isAllDay ? startOfDay(item.startDate) : new Date(item.startDate)).getTime();
const inOrder = <Item extends Timed>(items: Item[]) => items.sort((left, right) => startsAt(left) - startsAt(right) || left.id.localeCompare(right.id));
