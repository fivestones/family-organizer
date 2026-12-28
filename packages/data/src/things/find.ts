import { useMemo } from 'react';
import { sql } from 'kysely';
import { assigneesOn } from '../chores/schedule';
import { dayToDate } from '../chores/family-day';
import { useChoreBoard } from '../chores/board';
import { choresInRoutines, isHiddenFromDayList } from '../chores/routines';
import type { Chore, Day } from '../chores/types';
import { eventsOn } from '../calendar/occurrences';
import { toCalendarItem, useCalendar } from '../calendar/reads';
import type { CalendarItem } from '../calendar/types';
import { currentDevice } from '../powersync/current';
import { useLiveRead } from '../powersync/live';
import { all, sqlFor, type Reader } from '../powersync/sql';
import type { QueryResult } from '../query-result';
import { hasScheduledChildren } from '../tasks/progress';
import { useTaskSeriesWithTasks } from '../tasks/reads';
import { isPulledForward, seriesQueue, tasksForDate } from '../tasks/scheduler';
import type { SeriesWithTasks } from '../tasks/types';
import { addressOf, allOf, type Address, type Pointer } from './address';
import { LABEL_TABLES, readLabels, toLabelRows } from './about';
import { describeThing, type Thing } from './describe';
import { PAGE_POINTERS, pointerToChore, pointerToEvent } from './pointer';

// Finding something to point at.

/** As many of each kind as are found at once. */
const [CHORES_FOUND, EVENTS_FOUND, SERIES_FOUND, TASKS_FOUND, FILES_FOUND] = [8, 12, 8, 25, 8];

export async function readFound(reader: Reader, words: string) {
    const has = (column: 'name' | 'title') => sql<boolean>`instr(lower(${sql.ref(column)}), ${words}) > 0`;
    const idsOf = (rows: Array<{ id: string }>) => rows.map(({ id }) => id);
    const chores = idsOf(await all(reader, sqlFor.selectFrom('chores').select('id').where(has('title')).orderBy('sort_order').orderBy('id').limit(CHORES_FOUND)));
    // The latest first, so that those still to come are before those long past.
    const events = await all(reader, sqlFor.selectFrom('calendar_items').selectAll().where(has('title')).orderBy(sql`coalesce(starts_at, start_date)`, 'desc').orderBy('id').limit(EVENTS_FOUND));
    const series = idsOf(await all(reader, sqlFor.selectFrom('task_series').select('id').where(has('name')).orderBy('updated_at', 'desc').orderBy('id').limit(SERIES_FOUND)));
    const tasks = idsOf(await all(reader, sqlFor.selectFrom('tasks').select('id').where(has('title')).where('is_day_break', '=', 0).orderBy('updated_at', 'desc').orderBy('id').limit(TASKS_FOUND)));
    const files = idsOf(await all(reader, sqlFor.selectFrom('task_attachments').select('id').where(has('name')).orderBy('updated_at', 'desc').orderBy('id').limit(FILES_FOUND)));
    const addresses = [...chores.map((id) => addressOf('chore', id)), ...events.map(foundEvent), ...series.map((id) => addressOf('series', id)), ...tasks.map((id) => addressOf('task', id)), ...files.map((id) => addressOf('task_file', id))];
    return readLabels(reader, addresses);
}

/** An event by itself, or, for a date with an event of its own, that date. */
const foundEvent = (row: Parameters<typeof toCalendarItem>[0]): Address => (row.rrule ? addressOf('event', row.id) : pointerToEvent(toCalendarItem(row)).address);

const NOTHING: Thing[] = [];

/** Live. What in the app has these words in its name: pages, then chores, events, series, tasks and their files. Nothing for no words. */
export function useThingsNamed(words: string): QueryResult<Thing[]> {
    const wanted = words.trim().toLowerCase();
    return useLiveRead(
        currentDevice().db,
        LABEL_TABLES,
        (reader) => (wanted ? readFound(reader, wanted) : readLabels(reader, [])),
        (raw) => {
            const rows = toLabelRows(raw);
            const pages = wanted ? PAGE_POINTERS.filter(({ name }) => name.toLowerCase().includes(wanted)) : [];
            return [...pages, ...raw.addresses.map((address) => ({ address: address as Address, name: '', within: [] }))].map((pointer) => describeThing(pointer, rows)).filter(({ isDeleted }) => !isDeleted);
        },
        NOTHING,
        [wanted]
    );
}

/** The tasks each of these people has on a day, those of the first of them first. */
export function tasksOnFor(people: readonly string[], day: Day, entries: readonly SeriesWithTasks[], chores: readonly Chore[]): Pointer[] {
    const date = dayToDate(day);
    const byId = new Map(chores.map((chore) => [chore.id, chore]));
    return people.flatMap((person) =>
        entries.flatMap(({ series, tasks }) => {
            const chore = series.choreId ? byId.get(series.choreId) : undefined;
            if (!chore || (series.familyMemberId && series.familyMemberId !== person)) return [];
            const isTheirTurn = assigneesOn(chore, date).includes(person);
            if (!isTheirTurn && !(series.familyMemberId && isPulledForward(series, day))) return [];
            const given = tasksForDate([...tasks], chore, date, seriesQueue(series, day));
            const ids = new Set(given.map(({ id }) => id));
            return given
                .filter(({ id }) => !hasScheduledChildren(id, ids, [...tasks]))
                .map(({ id, title }): Pointer => ({ address: addressOf('task', id), name: title || 'Untitled task', within: [addressOf('series', series.id), allOf('tasks')] }));
        })
    );
}

/** What is on the calendar on a day for any of these people. An event that says nobody is for everyone. */
export const eventsOnFor = (people: readonly string[], day: Day, items: readonly CalendarItem[]): Pointer[] =>
    eventsOn(items, day)
        .filter(({ pertainsTo }) => pertainsTo.length === 0 || pertainsTo.some(({ id }) => people.includes(id)))
        .map((event) => pointerToEvent(event, items.find(({ id }) => id === event.recurringEventId)));

/** The chores that fall to any of these people on a day, in the family's order. One folded into a routine is left out, as in the day's list. */
export function choresOnFor(people: readonly string[], day: Day, chores: readonly Chore[], inRoutines: ReadonlySet<string>): Pointer[] {
    const date = dayToDate(day);
    return chores.filter((chore) => !isHiddenFromDayList(chore, inRoutines) && assigneesOn(chore, date).some((id) => people.includes(id))).map((chore) => pointerToChore(chore, day));
}

/** Live. What is on today for these people: tasks, then events, then chores, of which there are the most. */
export function useTodaysThings(people: readonly string[], today: Day): Pointer[] {
    const { chores, routines } = useChoreBoard(today).data;
    const { items } = useCalendar().data;
    const { data: entries } = useTaskSeriesWithTasks();
    const key = people.join();
    return useMemo(
        () => [...tasksOnFor(people, today, entries, chores), ...eventsOnFor(people, today, items), ...choresOnFor(people, today, chores, choresInRoutines(routines))],
        // eslint-disable-next-line react-hooks/exhaustive-deps -- the people, not the list they came in
        [key, today, entries, chores, items, routines]
    );
}
