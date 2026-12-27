import { RRule } from 'rrule';
import { addDays, dayToDate } from '../chores/family-day';
import type { Day } from '../chores/types';
import { clockAt, dayOf, readWritten, zoneOf } from './clock';
import { nepaliCalendarWith, readNepali, writeNepali, type NepaliCalendar, type NepaliYear } from './nepali';
import type { NepaliChanges } from './nepali-years';
import { correctedDay, keptOn } from './nepali-repeat';
import { readDates, readRule, replacedDates } from './occurrences';
import { correctedEvent } from './series';
import { isRemovedElsewhere, type CalendarItem, type CalendarItemFields } from './types';

// What correcting the Nepali calendar does to the events on it. The server works it out and writes it down
// (lib/server/nepali-calendar.ts), and the parents are shown it.

/** What it takes of an event to know where it goes. */
export type DatedEvent = Pick<
    CalendarItem,
    'id' | 'isAllDay' | 'startDate' | 'endDate' | 'timeZone' | 'nepaliStart' | 'rrule' | 'rdates' | 'exdates' | 'xProps' | 'recurringEventId' | 'recurrenceId' | 'status' | 'sourceType' | 'sourceSyncStatus'
>;

export interface Correction {
    changes: NepaliChanges;
    /** The events whose rows have to be written again, and what to write. */
    updates: Array<{ id: string; fields: CalendarItemFields }>;
}

/** More than anybody would read. Beyond it an event that stays where it is goes unmentioned. */
const MOST_STAYED = 300;

/** The months of these years that are now somewhere else, or of another length. */
function changedMonths(years: readonly number[], before: NepaliCalendar, after: NepaliCalendar): NepaliChanges['months'] {
    return years.flatMap((year) =>
        Array.from({ length: 12 }, (_, month) => month).flatMap((month) => {
            const [was, now] = [before, after].map((calendar) => ({ first: calendar.fromNepali({ year, month, date: 1 }), length: calendar.monthLength(year, month) }));
            if (!was?.first || !was.length || !now?.first || !now.length || (was.first === now.first && was.length === now.length)) return [];
            return [{ year, month, was: { first: was.first, length: was.length }, now: { first: now.first, length: now.length } }];
        })
    );
}

/**
 * What changes when the calendar that had the years in `held` has those in `published`, of which `isSettled` are as
 * Nepal's committee has them. Events are looked for in the years of `published`, and only dates from `today` on are
 * listed, though every event that keeps to a Nepali date is put right.
 */
export function correctionOf(events: readonly DatedEvent[], held: readonly NepaliYear[], published: ReadonlyArray<NepaliYear & { isSettled?: boolean }>, today: Day): Correction {
    const before = nepaliCalendarWith(held);
    const after = nepaliCalendarWith([...held, ...published]);
    const years = published.map(({ year }) => year).sort((left, right) => left - right);
    const months = changedMonths(years, before, after);
    const settled = published.filter(({ year, isSettled }) => isSettled && months.some((month) => month.year === year)).map(({ year }) => year);
    const updates = putRight(events, before, after);
    if (months.length === 0) return { changes: { months, settled, moved: [], stayed: [] }, updates };

    const startOf = (year: number, calendar: NepaliCalendar) => calendar.fromNepali({ year, month: 0, date: 1 });
    const from = [today, startOf(years[0]!, before) ?? today].sort().at(-1)!;
    const to = startOf(years.at(-1)! + 1, before) ?? addDays(from, 366);
    const replaced = replacedDates(events);
    /** The days in these years an event is on, as it was before, less those taken out of it. */
    const daysOf = (event: DatedEvent): Day[] => {
        const zone = event.isAllDay ? null : zoneOf(event);
        const start = event.isAllDay ? dayToDate(event.startDate) : clockAt(new Date(event.startDate), zone);
        if (!event.rrule) return [dayOf(start)];
        const gone = new Set([...event.exdates, ...(replaced.get(event.id) ?? [])].flatMap((written) => readWritten(written, zone)?.clock ?? []).map(dayOf));
        const dates = readDates(event, start, zone, before)?.between(addDaysTo(from, -1), addDaysTo(to, 1), true) ?? [];
        return dates.map(dayOf).filter((day) => !gone.has(day));
    };

    const moved: NepaliChanges['moved'] = [];
    const stayed: NepaliChanges['stayed'] = [];
    for (const event of events) {
        if (event.status === 'cancelled' || isRemovedElsewhere(event)) continue;
        const held = readNepali(event.nepaliStart);
        if (held) {
            for (const was of daysOf(event)) {
                const now = correctedDay(was, held, before, after);
                const [kept, nepaliWas, nepaliNow] = [keptOn(was, held, before), before.toNepali(was), after.toNepali(now)];
                if (!kept || !nepaliWas || !nepaliNow || (now < today && was < today)) continue;
                if (now === was && nepaliNow.month === nepaliWas.month) continue;
                moved.push({ itemId: event.id, keeps: writeNepali(kept), nepaliWas: writeNepali(nepaliWas), nepaliNow: writeNepali(nepaliNow), was, now });
            }
        } else if (happensRarely(event)) {
            for (const day of daysOf(event)) {
                const [was, now] = [before.toNepali(day), after.toNepali(day)];
                if (day >= today && day <= to && was && now && writeNepali(was) !== writeNepali(now)) stayed.push({ itemId: event.id, day, was: writeNepali(was), now: writeNepali(now) });
            }
        }
    }
    moved.sort((left, right) => (left.now < right.now ? -1 : 1));
    stayed.sort((left, right) => (left.day < right.day ? -1 : 1));
    return { changes: { months, settled, moved, stayed: stayed.slice(0, MOST_STAYED) }, updates };
}

const addDaysTo = (day: Day, count: number) => dayToDate(addDays(day, count));

/** An event of its own day: on once, or once a year. What happens every week is no concern of another calendar's. */
function happensRarely(event: DatedEvent): boolean {
    if (!event.rrule) return true;
    const zone = event.isAllDay ? null : zoneOf(event);
    return readRule(event, event.isAllDay ? dayToDate(event.startDate) : clockAt(new Date(event.startDate), zone), zone)?.options.freq === RRule.YEARLY;
}

/** Every event that keeps to a Nepali date and is not on it, as it should be. */
function putRight(events: readonly DatedEvent[], before: NepaliCalendar, after: NepaliCalendar): Correction['updates'] {
    const byId = new Map(events.map((event) => [event.id, event]));
    return events.flatMap((event) => {
        const series = event.recurringEventId ? byId.get(event.recurringEventId) ?? null : null;
        if (!event.nepaliStart && !series?.nepaliStart) return [];
        const fields = correctedEvent(event, series, before, after);
        return fields ? [{ id: event.id, fields }] : [];
    });
}
