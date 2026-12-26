import { addDays, dayToDate, daysBetween, isDay, weekdayOf } from '../chores/family-day';
import type { Day } from '../chores/types';
import { currentDevice, newId } from '../powersync/current';
import { clockAt, DAY_MS, dayOf, momentAt, readWritten, zoneOf } from './clock';
import { readRule } from './occurrences';
import type { CalendarChange, CalendarItem, CalendarItemFields } from './types';

// Changing and removing the dates of a repeating event: one of them, one and every later one, or all of them.
//
// A repeating event is one row. To change one date alone, that date is taken out of it and given a row of its own. To
// change a date and those after it, the event ends the day before and a new one goes on from there. In both, and when
// the whole event moves, everything written about its dates goes with them: those taken out or added, the ones that
// already have rows of their own, and the days its rule names.

export type DateScope = 'single' | 'following' | 'all';

/** What an event is changed to. `memberIds` and `tagIds`, when given, become exactly whom it is for and its tags. */
export interface EventChange {
    fields: CalendarItemFields;
    memberIds?: readonly string[];
    tagIds?: readonly string[];
}

/** What it takes, for `changeCalendar`, and the event that has the change once it is made. */
export interface ChangedEvent {
    changes: CalendarChange[];
    itemId: string;
}

/** The repeating event a date belongs to, or was changed from. `null` for an event that happens once. */
export function seriesOf(item: CalendarItem, items: readonly CalendarItem[]): CalendarItem | null {
    const id = item.recurringEventId ?? item.id;
    const held = items.find((candidate) => candidate.id === id);
    return held?.rrule ? held : null;
}

/** Which dates a change can be for, when there is a choice. An event that happens once has none, nor has a date with a row of its own. */
export function scopesOf(item: CalendarItem, items: readonly CalendarItem[]): DateScope[] {
    const series = item.recurringEventId ? null : seriesOf(item, items);
    if (!series) return [];
    return isFirstDate(item, series) ? ['single', 'all'] : ['single', 'following', 'all'];
}

/** When an event starts, on its clock. */
const startOn = (item: Pick<CalendarItem, 'isAllDay' | 'startDate'>, zone: string | null): Date => (item.isAllDay ? dayToDate(item.startDate) : clockAt(new Date(item.startDate), zone));
const lengthOf = (item: Pick<CalendarItem, 'isAllDay' | 'startDate' | 'endDate'>): number =>
    item.isAllDay ? Math.max(1, daysBetween(item.startDate, item.endDate)) * DAY_MS : Math.max(0, new Date(item.endDate).getTime() - new Date(item.startDate).getTime());
const isFirstDate = (item: CalendarItem, series: CalendarItem) => dayOf(startOn(item, zoneOf(series))) <= dayOf(startOn(series, zoneOf(series)));

// How far a date moved, which is how far everything written about the event's dates goes with it.

interface Move {
    zone: string | null;
    from: Day;
    to: Day;
    days: number;
    /** On the event's clock, so that a week later is the same time of day across a clock change. */
    ms: number;
    /** What it is once moved. */
    isAllDay: boolean;
    changesKind: boolean;
}

function moveOf(item: CalendarItem, next: CalendarItem): Move {
    const zone = zoneOf(next);
    const [before, after] = [startOn(item, zone), startOn(next, zone)];
    const [from, to] = [dayOf(before), dayOf(after)];
    return { zone, from, to, days: daysBetween(from, to), ms: after.getTime() - before.getTime(), isAllDay: next.isAllDay, changesKind: item.isAllDay !== next.isAllDay };
}

function datesFrom(clock: Date, length: number, { isAllDay, zone }: Pick<Move, 'isAllDay' | 'zone'>): CalendarItemFields {
    if (isAllDay) return { isAllDay, startDate: dayOf(clock), endDate: addDays(dayOf(clock), Math.round(length / DAY_MS)) };
    const start = momentAt(clock, zone);
    return { isAllDay, startDate: start.toISOString(), endDate: new Date(start.getTime() + length).toISOString() };
}

/** The dates of a row that has a date of the event to itself: as far on as the rest, at its own length. */
function movedAlone(row: CalendarItem, { zone, days, ms, changesKind }: Move): CalendarItemFields {
    const by = row.isAllDay || changesKind ? days * DAY_MS : ms;
    return datesFrom(new Date(startOn(row, zone).getTime() + by), lengthOf(row), { isAllDay: row.isAllDay, zone });
}

/** A date taken out, added or replaced, moved with the rest. */
function movedDate(written: string, { zone, days, ms, isAllDay }: Move): string {
    const date = ms === 0 ? null : readWritten(written, zone);
    if (!date) return written;
    return date.isDay || isAllDay ? addDays(dayOf(date.clock), days) : momentAt(new Date(date.clock.getTime() + ms), zone).toISOString();
}

// The rule.

const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
type RuleParts = Map<string, string>;

const partsOf = (rule: string): RuleParts =>
    new Map(
        rule
            .replace(/^RRULE:/i, '')
            .split(';')
            .map((part) => part.split('='))
            .filter((part): part is [string, string] => part.length === 2 && Boolean(part[0]?.trim() && part[1]?.trim()))
            .map(([key, value]) => [key.trim().toUpperCase(), value.trim()])
    );
const ruleOf = (parts: RuleParts): string => Array.from(parts, ([key, value]) => `${key}=${value}`).join(';');
const numbers = (list: string) => list.split(',').map(Number).filter(Number.isFinite);
const inOrder = (list: number[]) => Array.from(new Set(list)).sort((left, right) => left - right).join(',');
const compact = (moment: Date): string => moment.toISOString().replace(/[-:]|\.\d{3}/g, '');

/** Which of its weekday in the month a day is, counted from the end when that is how it was, or when not every month has as many. */
function placeInMonth(day: Day, fromTheEnd: boolean): number {
    const place = Math.ceil(Number(day.slice(8)) / 7);
    const isLast = addDays(day, 7).slice(0, 7) !== day.slice(0, 7);
    return place === 5 || (fromTheEnd && isLast) ? -1 : place;
}

/** A rule once a date of it has moved: every Tuesday becomes every Wednesday, the 3rd becomes the 5th. */
function movedRule(rule: string, { zone, from, to, days, ms, isAllDay, changesKind }: Move): string {
    const parts = partsOf(rule);
    const isByMonth = ['MONTHLY', 'YEARLY'].includes(parts.get('FREQ')?.toUpperCase() ?? '');
    const weekdays = parts.get('BYDAY')?.toUpperCase().split(',').map((written) => /^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(written.trim()));
    if (days !== 0 && weekdays?.every((weekday) => weekday !== null)) {
        const place = parts.get('BYSETPOS') ?? weekdays[0]?.[1];
        if (isByMonth && place) {
            const moved = placeInMonth(to, Number(place) < 0);
            parts.set('BYDAY', `${parts.has('BYSETPOS') ? '' : moved}${WEEKDAYS[weekdayOf(to)]}`);
            if (parts.has('BYSETPOS')) parts.set('BYSETPOS', String(moved));
        } else {
            parts.set('BYDAY', weekdays.map((weekday) => WEEKDAYS[(WEEKDAYS.indexOf(weekday?.[2] ?? '') + (days % 7) + 7) % 7]).join(','));
        }
    }
    if (days !== 0 && isByMonth) {
        const dates = parts.get('BYMONTHDAY');
        const [was, is] = [Number(from.slice(8)), Number(to.slice(8))];
        if (dates) parts.set('BYMONTHDAY', inOrder(numbers(dates).map((date) => (date < 0 ? is : Math.min(31, Math.max(1, date + is - was))))));
        const months = parts.get('BYMONTH');
        const on = Number(to.slice(5, 7)) - Number(from.slice(5, 7));
        if (months) parts.set('BYMONTH', inOrder(numbers(months).map((month) => ((month - 1 + on + 12) % 12) + 1)));
    }
    // An end written to the minute goes with the time of day, or the last date could fall just past it.
    const until = parts.get('UNTIL');
    const later = ms - days * DAY_MS;
    if (until?.includes('T') && later !== 0 && !isAllDay && !changesKind) {
        const last = readWritten(until, zone);
        if (last) parts.set('UNTIL', compact(momentAt(new Date(last.clock.getTime() + later), zone)));
    }
    return ruleOf(parts);
}

/** The rule up to the day before a date, and the rule from it on. Where the rule counts its dates, what is left of them. */
function splitRule(series: CalendarItem, item: CalendarItem): { before: string; after: string } {
    const zone = zoneOf(series);
    const at = startOn(item, zone);
    const before = partsOf(series.rrule ?? '');
    const after = new Map(before);
    const count = Number(before.get('COUNT'));
    if (count > 0) {
        const start = startOn(series, zone);
        const gone = readRule(series, start, zone)?.between(start, new Date(at.getTime() - 1), true).length ?? 0;
        after.set('COUNT', String(Math.max(1, count - gone)));
    }
    before.delete('COUNT');
    before.set('UNTIL', series.isAllDay ? addDays(dayOf(at), -1).replace(/-/g, '') : compact(new Date(new Date(item.startDate).getTime() - 1000)));
    return { before: ruleOf(before), after: ruleOf(after) };
}

// The event form on the web also keeps the dates taken out and added as the rows a person typed, some of them runs of
// days. It reads those in place of the dates where there are any, so they have to keep up.

const TAKEN_OUT = 'recurrenceExceptionRows';
const ADDED = 'recurrenceRdateRows';
interface Run {
    mode: 'date' | 'range';
    first: Day;
    last: Day;
}

function runsOf(item: CalendarItem, key: string): Run[] {
    const rows = item.xProps?.[key];
    return (Array.isArray(rows) ? rows : []).flatMap((row: Record<string, unknown> | null) => {
        const first = String(row?.rangeStart || row?.start || row?.date || '').slice(0, 10);
        const last = String(row?.rangeEnd || row?.end || first).slice(0, 10);
        if (!isDay(first) || !isDay(last)) return [];
        return [{ mode: row?.mode === 'range' ? 'range' : 'date', first: first < last ? first : last, last: first < last ? last : first }];
    });
}
const splitRuns = (runs: Run[], day: Day) => ({
    before: runs.filter((run) => run.first < day).map((run) => ({ ...run, last: run.last < day ? run.last : addDays(day, -1) })),
    after: runs.filter((run) => run.last >= day).map((run) => ({ ...run, first: run.first < day ? day : run.first })),
});
const movedRuns = (runs: Run[], days: number): Run[] => runs.map((run) => ({ ...run, first: addDays(run.first, days), last: addDays(run.last, days) }));

function withRuns(item: CalendarItem, takenOut: Run[], added: Run[]): Record<string, unknown> {
    const { [TAKEN_OUT]: _out, [ADDED]: _in, ...rest } = item.xProps ?? {};
    const rows = (runs: Run[]) => runs.map(({ mode, first, last }) => ({ mode, date: first, rangeStart: first, rangeEnd: last }));
    return { ...rest, ...(takenOut.length > 0 && { [TAKEN_OUT]: rows(takenOut) }), ...(added.length > 0 && { [ADDED]: rows(added) }) };
}

// The rows.

const idsOf = (list: ReadonlyArray<{ id: string }>) => list.map(({ id }) => id);

/** What the row's next version says of itself. */
function stamped(item: CalendarItem): CalendarItemFields {
    const now = currentDevice().now().toISOString();
    return { sequence: item.sequence + 1, dtStamp: now, lastModified: now };
}

/** What a row split from another starts with: what the event says, and nothing of where it was brought in from. */
function carried(item: CalendarItem, uid: string): CalendarItemFields {
    const { title, description, location, url, timeZone, status, eventType, visibility, transparency, priority, organizer, attendees, alarms, travelDurationBeforeMinutes, travelDurationAfterMinutes } = item;
    const now = currentDevice().now().toISOString();
    return {
        title, description, location, url, timeZone, status, eventType, visibility, transparency, priority, organizer, attendees, alarms, travelDurationBeforeMinutes, travelDurationAfterMinutes,
        uid: `${item.uid || item.id}-${uid}`, sequence: 0, dtStamp: now, lastModified: now,
    };
}

/** Takes one date out of the event, by the day it falls on. */
function takeOut(series: CalendarItem, written: string, day: Day): CalendarChange {
    const zone = zoneOf(series);
    const isOut = series.exdates.some((date) => dayOf(readWritten(date, zone)?.clock ?? new Date(0)) === day);
    const runs = runsOf(series, TAKEN_OUT);
    const isInRuns = runs.length === 0 || runs.some((run) => run.first <= day && run.last >= day);
    return {
        type: 'save',
        id: series.id,
        fields: {
            ...stamped(series),
            exdates: isOut ? series.exdates : [...series.exdates, written],
            ...(!isInRuns && { xProps: withRuns(series, [...runs, { mode: 'date', first: day, last: day }], runsOf(series, ADDED)) }),
        },
    };
}

/** The dates of an event that have rows of their own, from a day on. */
function rowsFrom(series: CalendarItem, items: readonly CalendarItem[], day: Day | null): CalendarItem[] {
    const own = items.filter((item) => item.recurringEventId === series.id && !item.rrule);
    if (day === null) return own;
    return own.filter((item) => {
        const replaced = item.recurrenceId ? readWritten(item.recurrenceId, zoneOf(series)) : null;
        return dayOf(replaced?.clock ?? startOn(item, zoneOf(series))) >= day;
    });
}

/** The event up to the day before one of its dates, with what is left over for one that goes on from there. */
function endBefore(series: CalendarItem, item: CalendarItem) {
    const zone = zoneOf(series);
    const day = dayOf(startOn(item, zone));
    const rule = splitRule(series, item);
    const isBefore = (written: string) => {
        const date = readWritten(written, zone);
        return !date || dayOf(date.clock) < day;
    };
    const isAfter = (written: string) => !isBefore(written);
    const [takenOut, added] = [splitRuns(runsOf(series, TAKEN_OUT), day), splitRuns(runsOf(series, ADDED), day)];
    const ended: CalendarItemFields = {
        ...stamped(series),
        rrule: rule.before,
        rdates: series.rdates.filter(isBefore),
        exdates: series.exdates.filter(isBefore),
        xProps: withRuns(series, takenOut.before, added.before),
    };
    return { ended, rest: { rrule: rule.after, rdates: series.rdates.filter(isAfter), exdates: series.exdates.filter(isAfter), takenOut: takenOut.after, added: added.after } };
}

/**
 * Changes an event as a screen shows it: `item` is the date someone opened, and `items` every event there is. `scope`
 * is which dates the change is for, of the ones `scopesOf` gives; without a choice it is for the event itself.
 */
export function changeEvent(item: CalendarItem, items: readonly CalendarItem[], scope: DateScope | null, { fields, memberIds, tagIds }: EventChange): ChangedEvent {
    const series = item.recurringEventId ? null : seriesOf(item, items);
    if (!series) return { itemId: item.id, changes: [{ type: 'save', id: item.id, fields: { ...stamped(item), ...fields }, memberIds, tagIds }] };

    const next: CalendarItem = { ...item, ...fields };
    const zone = zoneOf(series);
    const day = dayOf(startOn(item, zone));
    const people = memberIds ?? idsOf(item.pertainsTo);
    const labels = tagIds ?? idsOf(item.tags);

    if (scope === 'single') {
        const itemId = newId();
        const written = item.isAllDay ? day : new Date(item.startDate).toISOString();
        const alone: CalendarItemFields = {
            ...carried(item, written),
            isAllDay: next.isAllDay,
            startDate: next.startDate,
            endDate: next.endDate,
            ...fields,
            rrule: null,
            rdates: [],
            exdates: [],
            recurringEventId: series.id,
            recurrenceId: written,
            xProps: withRuns(item, [], []),
        };
        return { itemId, changes: [takeOut(series, written, day), { type: 'save', id: itemId, fields: alone, memberIds: people, tagIds: labels }] };
    }

    const move = moveOf(item, next);
    const moved = (dates: readonly string[]) => dates.map((written) => movedDate(written, move));

    if (scope === 'following' && !isFirstDate(item, series)) {
        const itemId = newId();
        const { ended, rest } = endBefore(series, item);
        const goingOn: CalendarItemFields = {
            ...carried(series, `split-${itemId}`),
            ...fields,
            ...datesFrom(startOn(next, move.zone), lengthOf(next), move),
            rrule: movedRule(rest.rrule, move),
            rdates: moved(rest.rdates),
            exdates: moved(rest.exdates),
            xProps: withRuns(series, movedRuns(rest.takenOut, move.days), movedRuns(rest.added, move.days)),
        };
        return {
            itemId,
            changes: [
                { type: 'save', id: series.id, fields: ended },
                { type: 'save', id: itemId, fields: goingOn, memberIds: people, tagIds: labels },
                ...rowsFrom(series, items, day).map((row): CalendarChange => ({ type: 'save', id: row.id, fields: { ...stamped(row), ...movedAlone(row, move), recurringEventId: itemId, recurrenceId: row.recurrenceId && movedDate(row.recurrenceId, move) } })),
            ],
        };
    }

    const whole: CalendarItemFields = {
        ...stamped(series),
        ...fields,
        ...datesFrom(new Date(startOn(series, zone).getTime() + (move.isAllDay ? move.days * DAY_MS : move.ms)), lengthOf(next), move),
        rrule: movedRule(series.rrule ?? '', move),
        rdates: moved(series.rdates),
        exdates: moved(series.exdates),
        xProps: withRuns(series, movedRuns(runsOf(series, TAKEN_OUT), move.days), movedRuns(runsOf(series, ADDED), move.days)),
    };
    const own = move.ms === 0 ? [] : rowsFrom(series, items, null);
    return {
        itemId: series.id,
        changes: [
            { type: 'save', id: series.id, fields: whole, memberIds, tagIds },
            ...own.map((row): CalendarChange => ({ type: 'save', id: row.id, fields: { ...stamped(row), ...movedAlone(row, move), recurrenceId: row.recurrenceId && movedDate(row.recurrenceId, move) } })),
        ],
    };
}

/** Removes an event as a screen shows it, or some dates of it. A date with a row of its own goes for good, not back to what the event said. */
export function removeEvent(item: CalendarItem, items: readonly CalendarItem[], scope: DateScope | null): ChangedEvent {
    const series = seriesOf(item, items);
    if (!series) return { itemId: item.id, changes: [{ type: 'remove', id: item.id }] };
    const zone = zoneOf(series);

    if (item.recurringEventId) {
        const replaced = item.recurrenceId ? readWritten(item.recurrenceId, zone) : null;
        const alone: CalendarChange = { type: 'remove', id: item.id };
        return { itemId: item.id, changes: replaced && item.recurrenceId ? [takeOut(series, item.recurrenceId, dayOf(replaced.clock)), alone] : [alone] };
    }

    const day = dayOf(startOn(item, zone));
    if (scope === 'single') return { itemId: item.id, changes: [takeOut(series, item.isAllDay ? day : new Date(item.startDate).toISOString(), day)] };
    if (scope !== 'following' || isFirstDate(item, series)) return { itemId: series.id, changes: [{ type: 'remove', id: series.id }] };

    const { ended } = endBefore(series, item);
    return { itemId: series.id, changes: [{ type: 'save', id: series.id, fields: ended }, ...rowsFrom(series, items, day).map((row): CalendarChange => ({ type: 'remove', id: row.id }))] };
}
