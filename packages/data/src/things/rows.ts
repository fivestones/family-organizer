import type { ClientDatabase } from '../powersync/schema';
import { all, sqlFor, type Reader } from '../powersync/sql';
import { toCalendarItem } from '../calendar/reads';
import { readAddress } from './address';
import type { ThingRows } from './ways-up';

// What a device reads to say what things are and what they are in.

export const THING_TABLES = ['task_series', 'tasks', 'task_attachments', 'chores', 'calendar_items'] as const;

type SeriesRow = Pick<ClientDatabase['task_series'], 'id' | 'name'>;
type TaskRow = Pick<ClientDatabase['tasks'], 'id' | 'title' | 'task_series_id' | 'parent_task_id' | 'workflow_state'>;
type FileRow = Pick<ClientDatabase['task_attachments'], 'id' | 'name' | 'task_id'>;
type ChoreRow = Pick<ClientDatabase['chores'], 'id' | 'title'>;

export interface RawThings {
    series: SeriesRow[];
    tasks: TaskRow[];
    files: FileRow[];
    chores: ChoreRow[];
    /** Each event, and every date of one that has an event of its own. */
    events: ClientDatabase['calendar_items'][];
}

export const NO_THINGS: RawThings = { series: [], tasks: [], files: [], chores: [], events: [] };

/** These things and everything they are in, as far as they are there. */
export async function readThings(reader: Reader, addresses: Iterable<string>): Promise<RawThings> {
    const chores = new Set<string>();
    const events = new Set<string>();
    const ids = { task_file: new Set<string>(), task: new Set<string>(), series: new Set<string>(), chore: chores, chore_on: chores, event: events, event_on: events, all: new Set<string>() };
    for (const address of Array.from(addresses)) {
        const read = readAddress(address);
        if (read) ids[read.kind].add(read.id);
    }
    const eventIds = Array.from(events);
    const files = ids.task_file.size > 0 ? await all<FileRow>(reader, sqlFor.selectFrom('task_attachments').select(['id', 'name', 'task_id']).where('id', 'in', Array.from(ids.task_file))) : [];
    for (const { task_id } of files) if (task_id) ids.task.add(task_id);
    // A task, then the heading over it, and so on up.
    const tasks: TaskRow[] = [];
    const asked = new Set<string>();
    for (let next = Array.from(ids.task); next.length > 0; ) {
        for (const id of next) asked.add(id);
        const found = await all<TaskRow>(reader, sqlFor.selectFrom('tasks').select(['id', 'title', 'task_series_id', 'parent_task_id', 'workflow_state']).where('id', 'in', next));
        tasks.push(...found);
        next = Array.from(new Set(found.map(({ parent_task_id }) => parent_task_id))).filter((id): id is string => id !== null && !asked.has(id));
    }
    for (const { task_series_id } of tasks) if (task_series_id) ids.series.add(task_series_id);
    const series = ids.series.size > 0 ? await all<SeriesRow>(reader, sqlFor.selectFrom('task_series').select(['id', 'name']).where('id', 'in', Array.from(ids.series))) : [];
    return {
        series,
        tasks,
        files,
        chores: chores.size > 0 ? await all<ChoreRow>(reader, sqlFor.selectFrom('chores').select(['id', 'title']).where('id', 'in', Array.from(chores))) : [],
        events: eventIds.length > 0 ? await all(reader, sqlFor.selectFrom('calendar_items').selectAll().where((each) => each.or([each('id', 'in', eventIds), each('recurring_event_id', 'in', eventIds)])).orderBy('id')) : [],
    };
}

export const toThingRows = (raw: RawThings): ThingRows => ({
    series: new Map(raw.series.map(({ id, name }) => [id, { name: name ?? '' }])),
    tasks: new Map(raw.tasks.map((row) => [row.id, { title: row.title ?? '', seriesId: row.task_series_id ?? '', parentId: row.parent_task_id, state: row.workflow_state ?? '' }])),
    files: new Map(raw.files.map(({ id, name, task_id }) => [id, { name: name ?? '', taskId: task_id ?? '' }])),
    chores: new Map(raw.chores.map(({ id, title }) => [id, { title: title ?? '' }])),
    events: new Map(raw.events.map((row) => [row.id, toCalendarItem(row)])),
});
