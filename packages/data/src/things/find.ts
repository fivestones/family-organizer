import { useMemo } from 'react';
import { sql } from 'kysely';
import { assigneesOn } from '../chores/schedule';
import { dayToDate } from '../chores/family-day';
import { useChores } from '../chores/catalog';
import type { Chore, Day } from '../chores/types';
import { currentDevice } from '../powersync/current';
import { useLiveRead } from '../powersync/live';
import { all, sqlFor, type Reader } from '../powersync/sql';
import type { QueryResult } from '../query-result';
import { hasScheduledChildren } from '../tasks/progress';
import { useTaskSeriesWithTasks } from '../tasks/reads';
import { isPulledForward, seriesQueue, tasksForDate } from '../tasks/scheduler';
import type { SeriesWithTasks } from '../tasks/types';
import { addressOf, allOf, PAGES, type Address, type Pointer } from './address';
import { describeThing, type Thing } from './describe';
import { readThings, THING_TABLES, toThingRows, type RawThings } from './rows';
import { PAGE_POINTERS } from './pointer';

// Finding something to point at.

/** As many of each kind as are found at once. */
const [SERIES_FOUND, TASKS_FOUND, FILES_FOUND] = [8, 25, 8];

export async function readFound(reader: Reader, words: string): Promise<{ addresses: Address[]; things: RawThings }> {
    const has = (column: 'name' | 'title') => sql<boolean>`instr(lower(${sql.ref(column)}), ${words}) > 0`;
    const idsOf = (rows: Array<{ id: string }>) => rows.map(({ id }) => id);
    const series = idsOf(await all(reader, sqlFor.selectFrom('task_series').select('id').where(has('name')).orderBy('updated_at', 'desc').orderBy('id').limit(SERIES_FOUND)));
    const tasks = idsOf(await all(reader, sqlFor.selectFrom('tasks').select('id').where(has('title')).where('is_day_break', '=', 0).orderBy('updated_at', 'desc').orderBy('id').limit(TASKS_FOUND)));
    const files = idsOf(await all(reader, sqlFor.selectFrom('task_attachments').select('id').where(has('name')).orderBy('updated_at', 'desc').orderBy('id').limit(FILES_FOUND)));
    const addresses = [...series.map((id) => addressOf('series', id)), ...tasks.map((id) => addressOf('task', id)), ...files.map((id) => addressOf('task_file', id))];
    return { addresses, things: await readThings(reader, addresses) };
}

const NOTHING: Thing[] = [];

/** Live. What in the app has these words in its name: pages, then series, tasks and their files. Nothing for no words. */
export function useThingsNamed(words: string): QueryResult<Thing[]> {
    const wanted = words.trim().toLowerCase();
    return useLiveRead(
        currentDevice().db,
        THING_TABLES,
        (reader) => (wanted ? readFound(reader, wanted) : Promise.resolve({ addresses: [], things: { series: [], tasks: [], files: [] } })),
        ({ addresses, things }) => {
            const rows = toThingRows(things);
            const pages = wanted ? PAGE_POINTERS.filter(({ name }) => name.toLowerCase().includes(wanted)) : [];
            return [...pages, ...addresses.map((address) => ({ address, name: '', within: [] }))].map((pointer) => describeThing(pointer, rows)).filter(({ isDeleted }) => !isDeleted);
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

/** Live. What is on today for these people. */
export function useTodaysThings(people: readonly string[], today: Day): Pointer[] {
    const { data: chores } = useChores();
    const { data: entries } = useTaskSeriesWithTasks();
    const key = people.join();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the people, not the list they came in
    return useMemo(() => tasksOnFor(people, today, entries, chores), [key, today, entries, chores]);
}
