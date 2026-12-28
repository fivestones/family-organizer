import type { ClientDatabase } from '../powersync/schema';
import { all, sqlFor, type Reader } from '../powersync/sql';
import { readAddress } from './address';
import type { ThingRows } from './ways-up';

// What a device reads to say what things are and what they are in.

export const THING_TABLES = ['task_series', 'tasks', 'task_attachments'] as const;

type SeriesRow = Pick<ClientDatabase['task_series'], 'id' | 'name'>;
type TaskRow = Pick<ClientDatabase['tasks'], 'id' | 'title' | 'task_series_id' | 'parent_task_id' | 'workflow_state'>;
type FileRow = Pick<ClientDatabase['task_attachments'], 'id' | 'name' | 'task_id'>;

export interface RawThings {
    series: SeriesRow[];
    tasks: TaskRow[];
    files: FileRow[];
}

/** These things and everything they are in, as far as they are there. */
export async function readThings(reader: Reader, addresses: Iterable<string>): Promise<RawThings> {
    const ids = { task_file: new Set<string>(), task: new Set<string>(), series: new Set<string>(), all: new Set<string>() };
    for (const address of Array.from(addresses)) {
        const read = readAddress(address);
        if (read) ids[read.kind].add(read.id);
    }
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
    return { series, tasks, files };
}

export const toThingRows = (raw: RawThings): ThingRows => ({
    series: new Map(raw.series.map(({ id, name }) => [id, { name: name ?? '' }])),
    tasks: new Map(raw.tasks.map((row) => [row.id, { title: row.title ?? '', seriesId: row.task_series_id ?? '', parentId: row.parent_task_id, state: row.workflow_state ?? '' }])),
    files: new Map(raw.files.map(({ id, name, task_id }) => [id, { name: name ?? '', taskId: task_id ?? '' }])),
});
