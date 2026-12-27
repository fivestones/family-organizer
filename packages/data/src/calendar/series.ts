import { addDays, dayToDate, daysBetween, isDay, weekdayOf } from '../chores/family-day';
import type { Day } from '../chores/types';
import { currentDevice, newId } from '../powersync/current';
import { clockAt, DAY_MS, dayOf, momentAt, readWritten, zoneOf } from './clock';
import { nepaliCalendar, readNepali, writeNepali, type KeptNepali, type NepaliCalendar } from './nepali';
import { canKeepNepali, correctedDay, keptOn, monthOf, nepaliMonthsOn, nepaliRepeatOf, nepaliStartOn } from './nepali-repeat';
import { readDates } from './occurrences';
import { happensOften, placeInMonth as placeOf, withTimesMoved } from './repeat';
import type { CalendarChange, CalendarItem, CalendarItemFields } from './types';

// Changing and removing the dates of a repeating event: one of them, one and every later one, or all of them.
//
// A repeating event is one row. To change one date alone, that date is taken out of it and given a row of its own. To
// change a date and those after it, the event ends the day before and a new one goes on from there. In both, and when
// the whole event moves, everything written about its dates goes with them: those taken out or added, the ones that
// already have rows of their own, and the days its rule names.
//
// An event that keeps to a Nepali date moves on the Nepali calendar: from the 1st of a month to the 5th is so on each of
// its dates, however many days that is.

export type DateScope = 'single' | 'following' | 'all';

/** A day, or a run of them, as the web's event form lists the ones taken out of an event and added to it. */
export interface DayRun {
    mode: 'date' | 'range';
    first: Day;
    last: Day;
}

/** How an event is to repeat from now on, as a form leaves it. It is used as given, and does not move with the event. */
export interface Repeats {
    /** `null` for an event that happens once. */
    rrule: string | null;
    /** The days taken out of it and added to it. Left out, those it has stay. */
    takenOut?: readonly DayRun[];
    added?: readonly DayRun[];
}

/**
 * What an event is changed to. `memberIds` and `tagIds`, when given, become exactly whom it is for and its tags.
 * `repeats` is given only when that is changed too; without it the event's dates keep their pattern, moved with it.
 */
export interface EventChange {
    fields: CalendarItemFields;
    repeats?: Repeats;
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

/**
 * Which dates a change can be for, when there is a choice. An event that happens once has none, nor has a date with a
 * row of its own. How an event repeats cannot be changed for one date alone.
 */
export function scopesOf(item: CalendarItem, items: readonly CalendarItem[], { changesRepeats = false } = {}): DateScope[] {
    const series = item.recurringEventId ? null : seriesOf(item, items);
    if (!series) return [];
    const scopes: DateScope[] = isFirstDate(item, series) ? ['single', 'all'] : ['single', 'following', 'all'];
    return changesRepeats ? scopes.filter((scope) => scope !== 'single') : scopes;
}

/** When an event starts, on its clock. */
const startOn = (item: Pick<CalendarItem, 'isAllDay' | 'startDate'>, zone: string | null): Date => (item.isAllDay ? dayToDate(item.startDate) : clockAt(new Date(item.startDate), zone));
const lengthOf = (item: Pick<CalendarItem, 'isAllDay' | 'startDate' | 'endDate'>): number =>
    item.isAllDay ? Math.max(1, daysBetween(item.startDate, item.endDate)) * DAY_MS : Math.max(0, new Date(item.endDate).getTime() - new Date(item.startDate).getTime());
const isFirstDate = (item: CalendarItem, series: CalendarItem) => {
    const [at, first] = [startOn(item, zoneOf(series)), startOn(series, zoneOf(series))];
    return isOften(series) ? at <= first : dayOf(at) <= dayOf(first);
};

// How far a date moved, which is how far everything written about the event's dates goes with it.

interface Move {
    /** The zone of the event's clock, and the one it had. */
    zone: string | null;
    was: string | null;
    from: Day;
    to: Day;
    days: number;
    /** From one reading of the event's clock to another, so that a week later, or in another zone, is the same time of day. */
    ms: number;
    /** What it is once moved. */
    isAllDay: boolean;
    changesKind: boolean;
    /** For an event that keeps to a Nepali date, the one it kept to and the one it does now, when that is another. */
    nepali: { from: KeptNepali; to: KeptNepali } | null;
}

function moveOf(item: CalendarItem, next: CalendarItem): Move {
    const [was, zone] = [zoneOf(item), zoneOf(next)];
    const [before, after] = [startOn(item, was), startOn(next, zone)];
    const [from, to] = [dayOf(before), dayOf(after)];
    return { zone, was, from, to, days: daysBetween(from, to), ms: after.getTime() - before.getTime(), isAllDay: next.isAllDay, changesKind: item.isAllDay !== next.isAllDay, nepali: nepaliMove(item, next) };
}
function nepaliMove(item: CalendarItem, next: CalendarItem): Move['nepali'] {
    if (item.nepaliStart === next.nepaliStart || (item.rrule && !nepaliRepeatOf(item.rrule))) return null;
    const [from, to] = [readNepali(item.nepaliStart), readNepali(next.nepaliStart)];
    return from && to && { from, to };
}
/** A date of the event once it has moved. */
function movedDay(day: Day, { days, nepali }: Move): Day {
    const kept = nepali && keptOn(day, nepali.from, nepaliCalendar());
    return (kept && nepaliCalendar().keeping(nepaliMoved(kept, nepali!))) || addDays(day, days);
}
const nepaliMoved = (kept: KeptNepali, { from, to }: NonNullable<Move['nepali']>): KeptNepali => nepaliMonthsOn({ ...kept, date: to.date }, monthOf(to) - monthOf(from));
/** The Nepali date a row keeps to once it is on another day: the one it had, if it is still on that. */
function nepaliStartFor(item: CalendarItem, startsOn: Day): string | null {
    const held = readNepali(item.nepaliStart);
    if (!held) return null;
    return nepaliCalendar().keeping(held) === startsOn ? item.nepaliStart : nepaliStartOn(startsOn, nepaliCalendar(), held);
}
const isStill = ({ ms, was, zone, nepali }: Move) => ms === 0 && was === zone && nepali === null;

function datesFrom(clock: Date, length: number, { isAllDay, zone }: Pick<Move, 'isAllDay' | 'zone'>): CalendarItemFields {
    if (isAllDay) return { isAllDay, startDate: dayOf(clock), endDate: addDays(dayOf(clock), Math.round(length / DAY_MS)) };
    const start = momentAt(clock, zone);
    return { isAllDay, startDate: start.toISOString(), endDate: new Date(start.getTime() + length).toISOString() };
}

/** The dates of a row that has a date of the event to itself: as far on as the rest, at its own length. */
function movedAlone(row: CalendarItem, { days, ms, changesKind }: Move): CalendarItemFields {
    const zone = zoneOf(row);
    const by = row.isAllDay || changesKind ? days * DAY_MS : ms;
    const start = new Date(startOn(row, zone).getTime() + by);
    return { ...datesFrom(start, lengthOf(row), { isAllDay: row.isAllDay, zone }), nepaliStart: nepaliStartFor(row, dayOf(start)) };
}

/** A date taken out, added or replaced, moved with the rest. */
function movedDate(written: string, move: Move): string {
    const { zone, was, days, ms, isAllDay } = move;
    const date = isStill(move) ? null : readWritten(written, was);
    if (!date) return written;
    const day = movedDay(dayOf(date.clock), move);
    if (date.isDay || isAllDay) return day;
    // Moved by so many days, and to another time of day.
    const by = daysBetween(dayOf(date.clock), day) * DAY_MS + ms - days * DAY_MS;
    return momentAt(new Date(date.clock.getTime() + by), zone).toISOString();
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
    const isLast = addDays(day, 7).slice(0, 7) !== day.slice(0, 7);
    return fromTheEnd && isLast ? -1 : placeOf(day);
}

/** A rule once a date of it has moved: every Tuesday becomes every Wednesday, the 3rd becomes the 5th. */
function movedRule(rule: string, { zone, was, from, to, days, ms, isAllDay, changesKind }: Move): string {
    const later = ms - days * DAY_MS;
    const parts = partsOf(isAllDay || changesKind ? rule : withTimesMoved(rule, later / 60_000));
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
    if (until?.includes('T') && (later !== 0 || was !== zone) && !isAllDay && !changesKind) {
        const last = readWritten(until, was);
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
        const gone = readDates(series, start, zone)?.between(start, new Date(at.getTime() - 1), true).length ?? 0;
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

function runsOf(item: Pick<CalendarItem, 'xProps'>, key: string): DayRun[] {
    const rows = item.xProps?.[key];
    return (Array.isArray(rows) ? rows : []).flatMap((row: Record<string, unknown> | null) => {
        const first = String(row?.rangeStart || row?.start || row?.date || '').slice(0, 10);
        const last = String(row?.rangeEnd || row?.end || first).slice(0, 10);
        if (!isDay(first) || !isDay(last)) return [];
        return [{ mode: row?.mode === 'range' ? 'range' : 'date', first: first < last ? first : last, last: first < last ? last : first }];
    });
}
const splitRuns = (runs: DayRun[], day: Day) => ({
    before: runs.filter((run) => run.first < day).map((run) => ({ ...run, last: run.last < day ? run.last : addDays(day, -1) })),
    after: runs.filter((run) => run.last >= day).map((run) => ({ ...run, first: run.first < day ? day : run.first })),
});
const movedRuns = (runs: DayRun[], move: Move): DayRun[] => runs.map((run) => ({ ...run, first: movedDay(run.first, move), last: movedDay(run.last, move) }));

function withRuns(item: Pick<CalendarItem, 'xProps'>, takenOut: readonly DayRun[], added: readonly DayRun[]): Record<string, unknown> {
    const { [TAKEN_OUT]: _out, [ADDED]: _in, ...rest } = item.xProps ?? {};
    const rows = (runs: readonly DayRun[]) => runs.map(({ mode, first, last }) => ({ mode, date: first, rangeStart: first, rangeEnd: last }));
    return { ...rest, ...(takenOut.length > 0 && { [TAKEN_OUT]: rows(takenOut) }), ...(added.length > 0 && { [ADDED]: rows(added) }) };
}

// The rows.

const idsOf = (list: ReadonlyArray<{ id: string }>) => list.map(({ id }) => id);

const daysIn = (runs: readonly DayRun[]): Day[] => {
    const days = runs.flatMap(({ first, last }) => Array.from({ length: Math.max(0, daysBetween(first, last)) + 1 }, (_, index) => addDays(first, index)));
    return Array.from(new Set(days)).sort();
};

/** What an event says of its dates. */
interface Pattern {
    rrule: string;
    rdates: readonly string[];
    exdates: readonly string[];
    takenOut: DayRun[];
    added: DayRun[];
}
const patternOf = (item: CalendarItem): Pattern => ({ rrule: item.rrule ?? '', rdates: item.rdates, exdates: item.exdates, takenOut: runsOf(item, TAKEN_OUT), added: runsOf(item, ADDED) });

/** What it says of them once changed: as a form leaves them from `since` on, or else as they were, moved with it. */
function patternAfter(item: CalendarItem, { rrule, rdates, exdates, takenOut, added }: Pattern, move: Move, repeats: Repeats | undefined, since: Day | null = null): CalendarItemFields {
    const rule = repeats ? repeats.rrule : movedRule(rrule, move);
    if (!rule) return { rrule: null, rdates: [], exdates: [], xProps: withRuns(item, [], []) };
    const given = (runs: readonly DayRun[] | undefined) => runs && (since ? splitRuns([...runs], since).after : [...runs]);
    const [out, extra] = [given(repeats?.takenOut), given(repeats?.added)];
    return {
        rrule: rule,
        rdates: extra ? daysIn(extra) : rdates.map((written) => movedDate(written, move)),
        exdates: out ? daysIn(out) : exdates.map((written) => movedDate(written, move)),
        xProps: withRuns(item, out ?? movedRuns(takenOut, move), extra ?? movedRuns(added, move)),
    };
}

/** What a new event says of its dates. */
export function patternFor({ rrule, takenOut = [], added = [] }: Repeats): CalendarItemFields {
    if (!rrule) return {};
    const isListed = takenOut.length > 0 || added.length > 0;
    return { rrule, ...(isListed && { rdates: daysIn(added), exdates: daysIn(takenOut), xProps: withRuns({ xProps: null }, takenOut, added) }) };
}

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

const isOften = (series: Pick<CalendarItem, 'isAllDay' | 'rrule'>) => !series.isAllDay && happensOften(series.rrule);

/** Takes one date out of the event, by the day it falls on, or by the time as well for one that is on several times a day. */
function takeOut(series: CalendarItem, written: string, day: Day): CalendarChange {
    const zone = zoneOf(series);
    if (isOften(series)) return { type: 'save', id: series.id, fields: { ...stamped(series), exdates: Array.from(new Set([...series.exdates, written])) } };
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

/** Whether something written about an event's dates is of one before a date of it, which `at` is the start of. */
function comesBefore(series: CalendarItem, at: Date): (written: { clock: Date; isDay?: boolean }) => boolean {
    const day = dayOf(at);
    return ({ clock, isDay }) => (isOften(series) && !isDay ? clock < at : dayOf(clock) < day);
}

/** The dates of an event that have rows of their own, from one of its dates on. */
function rowsFrom(series: CalendarItem, items: readonly CalendarItem[], from: Date | null): CalendarItem[] {
    const own = items.filter((item) => item.recurringEventId === series.id && !item.rrule);
    if (from === null) return own;
    const isBefore = comesBefore(series, from);
    return own.filter((item) => {
        const replaced = item.recurrenceId ? readWritten(item.recurrenceId, zoneOf(series)) : null;
        return !isBefore(replaced ?? { clock: startOn(item, zoneOf(series)) });
    });
}

/** Whether an event has a date on a day of its clock, leaving out what is taken out of it. */
function hasDateOn(event: CalendarItem, day: Day): boolean {
    if (!event.rrule) return false;
    const zone = zoneOf(event);
    const start = startOn(event, zone);
    if (dayOf(start) === day || event.rdates.some((written) => dayOf(readWritten(written, zone)?.clock ?? new Date(0)) === day)) return true;
    const midnight = dayToDate(day);
    return (readDates(event, start, zone)?.between(midnight, new Date(midnight.getTime() + DAY_MS - 1), true).length ?? 0) > 0;
}

/** What becomes of dates that have rows of their own as the event changes to `event`: they go along, or go away with a date it no longer has. */
function rowsAlong(rows: readonly CalendarItem[], event: CalendarItem, move: Move, changesRepeats: boolean): CalendarChange[] {
    return rows.flatMap((row): CalendarChange[] => {
        const recurrenceId = row.recurrenceId && movedDate(row.recurrenceId, move);
        const replaced = recurrenceId ? readWritten(recurrenceId, move.zone) : null;
        if (!event.rrule || (changesRepeats && replaced && !hasDateOn(event, dayOf(replaced.clock)))) return [{ type: 'remove', id: row.id }];
        if (isStill(move) && row.recurringEventId === event.id) return [];
        return [{ type: 'save', id: row.id, fields: { ...stamped(row), ...movedAlone(row, move), recurringEventId: event.id, recurrenceId } }];
    });
}

/** The event up to the day before one of its dates, with what is left over for one that goes on from there. */
function endBefore(series: CalendarItem, item: CalendarItem) {
    const zone = zoneOf(series);
    const at = startOn(item, zone);
    const day = dayOf(at);
    const rule = splitRule(series, item);
    const isEarlier = comesBefore(series, at);
    const isBefore = (written: string) => {
        const date = readWritten(written, zone);
        return !date || isEarlier(date);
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
    const rest: Pattern = { rrule: rule.after, rdates: series.rdates.filter(isAfter), exdates: series.exdates.filter(isAfter), takenOut: takenOut.after, added: added.after };
    return { ended, rest };
}

/**
 * Changes an event as a screen shows it: `item` is the date someone opened, and `items` every event there is. `scope`
 * is which dates the change is for, of the ones `scopesOf` gives; without a choice it is for the event itself.
 */
export function changeEvent(item: CalendarItem, items: readonly CalendarItem[], scope: DateScope | null, { fields, repeats, memberIds, tagIds }: EventChange): ChangedEvent {
    const startsOn = dayOf(startOn({ ...item, ...fields }, zoneOf({ ...item, ...fields })));
    const series = item.recurringEventId ? null : seriesOf(item, items);
    // Dragged to another day, it keeps to the Nepali date of that one. One that is now on every week keeps to none.
    const asked = fields.nepaliStart === undefined ? nepaliStartFor(item, startsOn) : fields.nepaliStart;
    const nepaliStart = scope === 'single' || canKeepNepali(repeats ? repeats.rrule : (series ?? item).rrule) ? asked : null;
    const next: CalendarItem = { ...item, ...fields, nepaliStart };
    const move = moveOf(item, next);
    if (!series) {
        const pattern = repeats && !item.recurringEventId ? patternAfter(item, patternOf(item), move, repeats) : {};
        return { itemId: item.id, changes: [{ type: 'save', id: item.id, fields: { ...stamped(item), ...fields, nepaliStart, ...pattern }, memberIds, tagIds }] };
    }

    const zone = zoneOf(series);
    // On the other calendar, it is on other dates.
    const changesRepeats = repeats !== undefined || Boolean(series.nepaliStart) !== Boolean(nepaliStart);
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
            nepaliStart,
            rrule: null,
            rdates: [],
            exdates: [],
            recurringEventId: series.id,
            recurrenceId: written,
            xProps: withRuns(item, [], []),
        };
        return { itemId, changes: [takeOut(series, written, day), { type: 'save', id: itemId, fields: alone, memberIds: people, tagIds: labels }] };
    }

    if (scope === 'following' && !isFirstDate(item, series)) {
        const itemId = newId();
        const { ended, rest } = endBefore(series, item);
        const goingOn: CalendarItemFields = {
            ...carried(series, `split-${itemId}`),
            ...fields,
            ...datesFrom(startOn(next, move.zone), lengthOf(next), move),
            nepaliStart,
            ...patternAfter(series, rest, move, repeats, move.from < move.to ? move.from : move.to),
        };
        return {
            itemId,
            changes: [
                { type: 'save', id: series.id, fields: ended },
                { type: 'save', id: itemId, fields: goingOn, memberIds: people, tagIds: labels },
                ...rowsAlong(rowsFrom(series, items, startOn(item, zone)), { ...series, ...goingOn, id: itemId }, move, changesRepeats),
            ],
        };
    }

    // One that no longer repeats is on the date that was open.
    const { start, keepsTo } = repeats?.rrule === null ? { start: startOn(next, move.zone), keepsTo: nepaliStart } : firstDateAfter(series, move, nepaliStart);
    const whole: CalendarItemFields = { ...stamped(series), ...fields, ...datesFrom(start, lengthOf(next), move), nepaliStart: keepsTo, ...patternAfter(series, patternOf(series), move, repeats) };
    return {
        itemId: series.id,
        changes: [{ type: 'save', id: series.id, fields: whole, memberIds, tagIds }, ...rowsAlong(rowsFrom(series, items, null), { ...series, ...whole }, move, changesRepeats)],
    };
}

/** Where the event's own first date is once one of its dates has moved, and the Nepali date that is. */
function firstDateAfter(series: CalendarItem, move: Move, nepaliStart: string | null): { start: Date; keepsTo: string | null } {
    const first = startOn(series, zoneOf(series));
    const day = movedDay(dayOf(first), move);
    const by = daysBetween(dayOf(first), day) * DAY_MS + (move.isAllDay ? 0 : move.ms - move.days * DAY_MS);
    if (nepaliStart === null) return { start: new Date(first.getTime() + by), keepsTo: null };
    const held = readNepali(series.nepaliStart);
    const keepsTo = !held ? nepaliStartOn(day, nepaliCalendar()) : move.nepali ? writeNepali(nepaliMoved(held, move.nepali)) : nepaliStartFor(series, day);
    return { start: new Date(first.getTime() + by), keepsTo };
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
    return { itemId: series.id, changes: [{ type: 'save', id: series.id, fields: ended }, ...rowsFrom(series, items, startOn(item, zone)).map((row): CalendarChange => ({ type: 'remove', id: row.id }))] };
}

/**
 * An event that keeps to a Nepali date, once the calendar has been corrected: on the day its date is on now, with
 * everything written about its dates, and those of `rows` that replace one of them, on theirs. Nothing for one that
 * stays where it is.
 */
export function correctedEvent(
    item: Pick<CalendarItem, 'isAllDay' | 'startDate' | 'endDate' | 'timeZone' | 'nepaliStart' | 'rrule' | 'rdates' | 'exdates' | 'xProps' | 'recurringEventId' | 'recurrenceId'>,
    series: Pick<CalendarItem, 'nepaliStart' | 'timeZone' | 'isAllDay'> | null,
    before: NepaliCalendar,
    after: NepaliCalendar
): CalendarItemFields | null {
    const zone = zoneOf(item);
    const nepali = readNepali(item.nepaliStart);
    const corrected = (day: Day) => (nepali ? correctedDay(day, nepali, before, after) : day);
    const correctedDate = (written: string, on: Pick<CalendarItem, 'nepaliStart' | 'timeZone' | 'isAllDay'>) => {
        const date = readWritten(written, zoneOf(on));
        const held = readNepali(on.nepaliStart);
        const day = date && held && correctedDay(dayOf(date.clock), held, before, after);
        if (!date || !day || day === dayOf(date.clock)) return written;
        return date.isDay || on.isAllDay ? day : momentAt(new Date(date.clock.getTime() + daysBetween(dayOf(date.clock), day) * DAY_MS), zoneOf(on)).toISOString();
    };
    const correctedUntil = (rule: string) => {
        const parts = partsOf(rule);
        const until = parts.get('UNTIL');
        const last = until ? readWritten(until, zone) : null;
        const day = last && corrected(dayOf(last.clock));
        if (!last || !day || day === dayOf(last.clock)) return rule;
        parts.set('UNTIL', last.isDay ? day.replace(/-/g, '') : compact(momentAt(new Date(last.clock.getTime() + daysBetween(dayOf(last.clock), day) * DAY_MS), zone)));
        return ruleOf(parts);
    };

    const changed: CalendarItemFields = {};
    const clock = startOn(item, zone);
    const day = nepali && after.keeping(nepali);
    if (day && day !== dayOf(clock)) Object.assign(changed, datesFrom(new Date(clock.getTime() + daysBetween(dayOf(clock), day) * DAY_MS), lengthOf(item), { isAllDay: item.isAllDay, zone }));
    if (nepali && item.rrule && nepaliRepeatOf(item.rrule)) {
        const [rrule, rdates, exdates] = [correctedUntil(item.rrule), item.rdates.map((written) => correctedDate(written, item)), item.exdates.map((written) => correctedDate(written, item))];
        if (rrule !== item.rrule) changed.rrule = rrule;
        if (rdates.join() !== item.rdates.join()) changed.rdates = rdates;
        if (exdates.join() !== item.exdates.join()) changed.exdates = exdates;
        const [takenOut, added] = [runsOf(item, TAKEN_OUT), runsOf(item, ADDED)].map((runs) => runs.map((run) => ({ ...run, first: corrected(run.first), last: corrected(run.last) })));
        const xProps = withRuns(item, takenOut!, added!);
        if ((takenOut!.length > 0 || added!.length > 0) && JSON.stringify(xProps) !== JSON.stringify(item.xProps)) changed.xProps = xProps;
    }
    if (series?.nepaliStart && item.recurrenceId) {
        const recurrenceId = correctedDate(item.recurrenceId, series);
        if (recurrenceId !== item.recurrenceId) changed.recurrenceId = recurrenceId;
    }
    return Object.keys(changed).length > 0 ? changed : null;
}
