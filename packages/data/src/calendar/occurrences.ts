import { RRule } from 'rrule';
import { addDays, dayToDate, daysBetween, isTimeZone, wallClock } from '../chores/family-day';
import type { Day } from '../chores/types';
import { isRemovedElsewhere, type CalendarItem } from './types';

// When a repeating event happens.
//
// A repeating event is one row with a rule. Its dates are those the rule gives, with its own first one and any added
// to it, less any taken out of it and any that has an event of its own: one moved or changed alone, or called off.
//
// A rule is worked out on the clock of the event's own time zone, so that a lesson at 4 PM stays at 4 PM when the
// clocks change, and a Saturday one stays on Saturday where that is still Friday in UTC. To the rule that clock is
// UTC: its 4 PM is 16:00Z, turned into the moment it stands for only once the rule has given its dates.

/** What an event says about when it happens. A row being edited may still leave some of it out. */
type Timed = Pick<CalendarItem, 'id' | 'startDate' | 'endDate' | 'isAllDay'> &
    Partial<{ [Field in 'timeZone' | 'rrule' | 'recurringEventId' | 'recurrenceId' | 'sourceType' | 'sourceSyncStatus' | 'status']: CalendarItem[Field] }> & {
        rdates?: readonly string[] | null;
        exdates?: readonly string[] | null;
    };

const DAY_MS = 86_400_000;
const FLOATING = /^(\d{4})-?(\d{2})-?(\d{2})(?:T(\d{2}):?(\d{2})(?::?(\d{2}))?(?:\.\d+)?)?$/;

/** The zone an event's clock is in, or `null` for this device's. */
const zoneOf = (item: Pick<Timed, 'timeZone'>): string | null => (isTimeZone(item.timeZone) ? item.timeZone : null);

/** What a clock shows at a moment, written as though that clock were UTC. */
function clockAt(moment: Date, zone: string | null): Date {
    const { day, minute } = wallClock(moment, zone);
    // A clock is a whole number of minutes from UTC, so the seconds are the moment's own.
    return new Date(dayToDate(day).getTime() + minute * 60_000 + (((moment.getTime() % 60_000) + 60_000) % 60_000));
}

/** The moment at which a clock shows a time. One the clocks jump over is taken as the time it would have been. */
function momentAt(clock: Date, zone: string | null): Date {
    const behind = (moment: Date) => clockAt(moment, zone).getTime() - moment.getTime();
    const first = new Date(clock.getTime() - behind(clock));
    const second = new Date(clock.getTime() - behind(first));
    return clockAt(second, zone).getTime() === clock.getTime() ? second : new Date(Math.max(first.getTime(), second.getTime()));
}

interface Written {
    /** On the event's clock, as though that were UTC. */
    clock: Date;
    /** Only a date was written, with no time. */
    isDay: boolean;
}

/** A date taken out of a repeating event, added to it or replaced, however it was written: `20270301`, `2027-03-01T16:00:00`, `…Z`. */
function readWritten(written: string, zone: string | null): Written | null {
    const text = written.trim();
    const floating = FLOATING.exec(text);
    if (floating) {
        const [, year, month, day, hour = '00', minute = '00', second = '00'] = floating;
        return { clock: new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}Z`), isDay: floating[4] === undefined };
    }
    const compact = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(text);
    const moment = new Date(compact ? `${compact[1]}-${compact[2]}-${compact[3]}T${compact[4]}:${compact[5]}:${compact[6]}Z` : text);
    return text === '' || Number.isNaN(moment.getTime()) ? null : { clock: clockAt(moment, zone), isDay: false };
}

const dayOf = (clock: Date): Day => clock.toISOString().slice(0, 10);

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
function readRule(item: Timed, start: Date, zone: string | null): RRule | null {
    const text = (item.rrule ?? '').trim().replace(/^RRULE:/i, '');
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

/**
 * The dates of one event that fall at least partly between two moments, soonest first. An event that does not repeat
 * has its one.
 */
export function occurrencesOf<Item extends Timed>(item: Item, replaced: ReplacedDates, from: Date, to: Date): Occurrence<Item>[] {
    if (!item.rrule) return isWithin(item, from, to) ? [{ ...item, occurrenceKey: item.id }] : [];

    const zone = item.isAllDay ? null : zoneOf(item);
    const start = item.isAllDay ? dayToDate(item.startDate) : clockAt(new Date(item.startDate), zone);
    const length = item.isAllDay ? Math.max(1, daysBetween(item.startDate, item.endDate)) * DAY_MS : Math.max(0, new Date(item.endDate).getTime() - new Date(item.startDate).getTime());
    const rule = readRule(item, start, zone);

    // Its own first date always counts, whether or not the rule gives it. A day either side of the window leaves room
    // for the clocks changing within it.
    const starts = new Set([start.getTime()]);
    const given = rule?.between(new Date(clockAt(from, zone).getTime() - length - DAY_MS), new Date(clockAt(to, zone).getTime() + DAY_MS), true);
    for (const date of given ?? []) starts.add(date.getTime());
    // An added date with no time is at the event's own.
    for (const { clock, isDay } of writtenIn(item.rdates, zone)) starts.add(isDay || item.isAllDay ? dayToDate(dayOf(clock)).getTime() + (start.getTime() % DAY_MS) : clock.getTime());

    const without = new Set([...writtenIn(item.exdates, zone), ...writtenIn(replaced.get(item.id), zone)].map(({ clock }) => dayOf(clock)));

    return Array.from(starts)
        .sort((left, right) => left - right)
        .filter((time) => !without.has(dayOf(new Date(time))))
        .map((time) => {
            const clock = new Date(time);
            if (item.isAllDay) return { ...item, startDate: dayOf(clock), endDate: addDays(dayOf(clock), length / DAY_MS), occurrenceKey: `${item.id}:${dayOf(clock)}` };
            const startsAt = time === start.getTime() ? new Date(item.startDate) : momentAt(clock, zone);
            return { ...item, startDate: startsAt.toISOString(), endDate: new Date(startsAt.getTime() + length).toISOString(), occurrenceKey: `${item.id}:${startsAt.toISOString()}` };
        })
        .filter((occurrence) => isWithin(occurrence, from, to));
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
