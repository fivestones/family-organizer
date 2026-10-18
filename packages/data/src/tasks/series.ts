import type { Day } from '../chores/types';
import { toServerForm } from '../policy';
import { currentDevice } from '../powersync/current';
import { recordHistory } from '../powersync/history';
import { mutate } from '../powersync/mutate';
import { deleteRow, insertRow, updateRow } from '../powersync/rows';
import { all, first, sqlFor, type Writer } from '../powersync/sql';
import type { Device } from '../powersync/device';
import { isTaskActiveState, isTaskWorkflowState } from './progress';
import { countTaskDayBlocks, plannedEndDate } from './schedule';
import type { TaskFileInput } from './mutations';
import type { Task, TaskResponseFieldType } from './types';

// Making and changing a task series: what it is, whose it is and which chore brings it up, and its tasks in order,
// as the editor holds them. One save is one transaction, worked out against the rows as the device holds them.

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export interface TaskSeriesDetails {
    name: string;
    description: string;
    familyMemberId: string | null;
    choreId: string | null;
    startDate: Day | null;
    targetEndDate: Day | null;
    workAheadAllowed: boolean;
}

/** One line of the editor: a task, or a day break. */
export interface TaskNode {
    id: string;
    title: string;
    indentationLevel: number;
    isDayBreak: boolean;
}

export interface SaveTaskSeriesResult {
    created: boolean;
    structureChanged: boolean;
    metadataChanged: boolean;
    historyRecorded: boolean;
}

function checkedDetails(details: TaskSeriesDetails): TaskSeriesDetails {
    if (!details || typeof details.name !== 'string') throw new TypeError('A task series is saved with its details.');
    for (const day of [details.startDate, details.targetEndDate]) {
        if (day !== null && (typeof day !== 'string' || !DAY.test(day))) throw new TypeError('A task series’ days are given as YYYY-MM-DD.');
    }
    return details;
}

/** Removes a task with what hangs off it, as the server's foreign keys will, so an offline view stays whole. */
async function deleteTaskWithItsRows(device: Device, writer: Writer, taskId: string): Promise<void> {
    const updates = await all(writer, sqlFor.selectFrom('task_updates').select('id').where('task_id', '=', taskId));
    for (const update of updates) {
        for (const row of await all(writer, sqlFor.selectFrom('task_update_attachments').select('id').where('update_id', '=', update.id))) await deleteRow(device, writer, 'task_update_attachments', row.id);
        for (const row of await all(writer, sqlFor.selectFrom('task_response_field_values').select('id').where('update_id', '=', update.id))) await deleteRow(device, writer, 'task_response_field_values', row.id);
        await deleteRow(device, writer, 'task_updates', update.id);
    }
    for (const row of await all(writer, sqlFor.selectFrom('task_attachments').select('id').where('task_id', '=', taskId))) await deleteRow(device, writer, 'task_attachments', row.id);
    for (const row of await all(writer, sqlFor.selectFrom('task_response_fields').select('id').where('task_id', '=', taskId))) await deleteRow(device, writer, 'task_response_fields', row.id);
    // A sub-task left behind keeps its place and loses its heading, as the server's foreign key does.
    for (const row of await all(writer, sqlFor.selectFrom('tasks').select('id').where('parent_task_id', '=', taskId))) await updateRow(device, writer, 'tasks', row.id, { parent_task_id: null });
    await deleteRow(device, writer, 'tasks', taskId);
}

/**
 * Saves a series and its tasks as the editor holds them: tasks added, changed, moved under a new heading, or gone.
 * Only the structure is written; where each task stands is left alone, so a save never undoes a tick made on
 * another device meanwhile. With a chore that repeats, the day the series was planned to end is set the first time
 * there are sittings, and moved when their number changes.
 *
 * The family's history gets one entry for it when `recordHistory` is set and something changed.
 */
export async function saveTaskSeries(seriesId: string, input: TaskSeriesDetails, nodes: readonly TaskNode[], options: { recordHistory: boolean }): Promise<SaveTaskSeriesResult> {
    if (typeof seriesId !== 'string' || !seriesId) throw new TypeError('A task series is saved under its id.');
    const details = checkedDetails(input);
    const device = currentDevice();
    return mutate(device, 'saveTaskSeries', async (writer) => {
        const at = device.now().toISOString();
        const series = await first(writer, sqlFor.selectFrom('task_series').selectAll().where('id', '=', seriesId));
        const held = await all(writer, sqlFor.selectFrom('tasks').selectAll().where('task_series_id', '=', seriesId));
        const heldById = new Map(held.map((row) => [row.id, row]));
        const created = !series;
        let structureChanged = created;

        // The series first, so the tasks have it to belong to.
        const metadata = {
            name: details.name,
            description: details.description,
            family_member_id: details.familyMemberId,
            chore_id: details.choreId,
            start_date: details.startDate,
            target_end_date: details.targetEndDate,
            work_ahead_allowed: details.workAheadAllowed,
        };
        let metadataChanged = false;
        if (!series) {
            await insertRow(device, writer, 'task_series', { id: seriesId, ...metadata, pull_forward_count: 0, created_at: at, updated_at: at });
        } else {
            const changed = (await updateRow(device, writer, 'task_series', seriesId, metadata)) ?? [];
            metadataChanged = changed.length > 0;
            if (metadataChanged) await updateRow(device, writer, 'task_series', seriesId, { updated_at: at });
        }

        // The heading over each task is the nearest line above it that is less indented.
        const stack: Array<{ id: string; level: number }> = [];
        const present = new Set<string>();
        for (let index = 0; index < nodes.length; index++) {
            const node = nodes[index] as TaskNode;
            const title = node.isDayBreak ? '' : node.title;
            const level = node.indentationLevel || 0;
            present.add(node.id);
            const existing = heldById.get(node.id);
            const next = nodes[index + 1];
            const isParent = next ? (next.indentationLevel || 0) > level : false;

            while (stack.length > 0 && (stack[stack.length - 1] as { level: number }).level >= level) stack.pop();
            const parentId = stack[stack.length - 1]?.id ?? null;
            stack.push({ id: node.id, level });

            const structure = { title, sort_order: index, indentation_level: level, is_day_break: node.isDayBreak };
            if (!existing) {
                structureChanged = true;
                await insertRow(device, writer, 'tasks', {
                    id: node.id,
                    task_series_id: seriesId,
                    parent_task_id: parentId,
                    ...structure,
                    child_tasks_complete: !isParent,
                    workflow_state: 'not_started',
                    last_active_state: 'not_started',
                    deferred_until: null,
                    created_at: at,
                    updated_at: at,
                });
                continue;
            }
            const changed =
                (existing.title ?? '') !== title ||
                (existing.sort_order ?? 0) !== index ||
                (existing.indentation_level ?? 0) !== level ||
                (existing.is_day_break === 1) !== node.isDayBreak ||
                (existing.parent_task_id ?? null) !== parentId;
            if (changed) {
                structureChanged = true;
                await updateRow(device, writer, 'tasks', node.id, { ...structure, parent_task_id: parentId, updated_at: at });
            }
        }
        for (const row of held) {
            if (present.has(row.id)) continue;
            structureChanged = true;
            await deleteTaskWithItsRows(device, writer, row.id);
        }

        // When the series was planned to end, against the chore's days.
        if (details.choreId && structureChanged) {
            const chore = await first(writer, sqlFor.selectFrom('chores').select(['start_date', 'rrule', 'exdates']).where('id', '=', details.choreId));
            if (chore?.rrule) {
                const tasks = await seriesTasks(writer, seriesId);
                const totalBlocks = countTaskDayBlocks(tasks);
                const baseline = series?.baseline_day_break_count ?? null;
                if (totalBlocks > 0 && (baseline === null || (totalBlocks !== baseline && series?.planned_end_date))) {
                    const exdates = parseDays(chore.exdates);
                    const end = plannedEndDate({ chore: { startDate: chore.start_date ?? details.startDate ?? at.slice(0, 10), rrule: chore.rrule, exdates }, seriesStartDate: details.startDate }, totalBlocks);
                    if (end) await updateRow(device, writer, 'task_series', seriesId, { planned_end_date: end, baseline_day_break_count: totalBlocks });
                }
            }
        }

        let historyRecorded = false;
        if (options.recordHistory && (structureChanged || metadataChanged) && device.principal.familyMemberId) {
            const name = details.name || 'Untitled';
            await recordHistory(device, writer, {
                domain: 'tasks',
                actionType: created ? 'task_series_created' : 'task_series_updated',
                summary: created ? `Created task series "${name}"` : structureChanged ? `Updated task series "${name}" structure` : `Updated task series "${name}"`,
                affectedMemberIds: [details.familyMemberId],
                taskSeriesId: seriesId,
                metadata: { taskCount: present.size, metadataChanged, taskStructureChanged: structureChanged, seriesName: name },
            });
            historyRecorded = true;
        }
        return { created, structureChanged, metadataChanged, historyRecorded };
    });
}

function parseDays(text: string | null): string[] {
    try {
        const parsed: unknown = text ? JSON.parse(text) : [];
        return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === 'string') : [];
    } catch {
        return [];
    }
}

/** A series' tasks as the scheduler reads them, from inside a transaction. Only what scheduling needs is filled in. */
async function seriesTasks(writer: Writer, seriesId: string): Promise<Task[]> {
    const rows = await all(writer, sqlFor.selectFrom('tasks').selectAll().where('task_series_id', '=', seriesId));
    return rows.map((row) => ({
        id: row.id,
        seriesId,
        parentId: row.parent_task_id,
        title: row.title ?? '',
        notes: row.notes,
        sortOrder: row.sort_order ?? 0,
        indentationLevel: row.indentation_level ?? 0,
        isDayBreak: row.is_day_break === 1,
        weight: row.weight,
        specificTime: row.specific_time,
        overrideWorkAhead: row.override_work_ahead === null ? null : row.override_work_ahead === 1,
        workflowState: isTaskWorkflowState(row.workflow_state) ? row.workflow_state : 'not_started',
        lastActiveState: isTaskActiveState(row.last_active_state) ? row.last_active_state : 'not_started',
        childTasksComplete: row.child_tasks_complete !== 0,
        completedAt: row.completed_at,
        completedOn: row.completed_on,
        deferredUntil: row.deferred_until,
        notedUntil: row.noted_until,
        isNotedIndefinitely: row.is_noted_indefinitely === 1,
        createdAt: row.created_at ?? '',
        attachments: [],
        responseFields: [],
        updates: [],
    }));
}

/** What a task's card changes besides its title and place. */
export interface TaskDetailsChanges {
    notes?: string | null;
    /** `HH:MM`. */
    specificTime?: string | null;
    weight?: number | null;
    overrideWorkAhead?: boolean | null;
}

export async function updateTaskDetails(taskId: string, changes: TaskDetailsChanges): Promise<void> {
    if (typeof taskId !== 'string' || !taskId) throw new TypeError('A task’s details are changed on the task.');
    const row: Record<string, unknown> = {};
    if (changes.notes !== undefined) row.notes = changes.notes;
    if (changes.specificTime !== undefined) row.specific_time = changes.specificTime || null;
    if (changes.weight !== undefined) {
        if (changes.weight !== null && (typeof changes.weight !== 'number' || !Number.isFinite(changes.weight))) throw new TypeError('A task’s weight is a number.');
        row.weight = changes.weight;
    }
    if (changes.overrideWorkAhead !== undefined) row.override_work_ahead = changes.overrideWorkAhead;
    const device = currentDevice();
    return mutate(device, 'updateTaskDetails', async (writer) => {
        if ((await updateRow(device, writer, 'tasks', taskId, { ...row, updated_at: device.now().toISOString() })) === null) throw new Error('That task no longer exists.');
    });
}

/** Puts a file already in object storage on a task. */
export async function addTaskAttachment(taskId: string, file: TaskFileInput): Promise<void> {
    if (typeof taskId !== 'string' || !taskId || !file?.id || !file.url) throw new TypeError('A task file needs its task and the file.');
    const device = currentDevice();
    const at = device.now().toISOString();
    return mutate(device, 'addTaskAttachment', async (writer) => {
        await insertRow(device, writer, 'task_attachments', {
            id: file.id,
            task_id: taskId,
            name: file.name,
            type: file.type,
            url: file.url,
            kind: file.kind ?? null,
            size_bytes: file.sizeBytes ?? null,
            width: file.width ?? null,
            height: file.height ?? null,
            duration_sec: file.durationSec ?? null,
            thumbnail_url: file.thumbnailUrl ?? null,
            thumbnail_width: file.thumbnailWidth ?? null,
            thumbnail_height: file.thumbnailHeight ?? null,
            blurhash: file.blurhash ?? null,
            waveform_peaks: file.waveformPeaks ?? null,
            created_at: at,
            updated_at: at,
        });
    });
}

export async function removeTaskAttachment(attachmentId: string): Promise<void> {
    if (typeof attachmentId !== 'string' || !attachmentId) throw new TypeError('Removing a task file needs the file.');
    const device = currentDevice();
    return mutate(device, 'removeTaskAttachment', async (writer) => {
        await deleteRow(device, writer, 'task_attachments', attachmentId);
    });
}

export interface NewResponseField {
    type: TaskResponseFieldType;
    label: string;
    description: string | null;
    weight: number;
    required: boolean;
}

/** Asks for something to be handed in with a task, after what it already asks for. Answers with the field's id. */
export async function addResponseField(taskId: string, field: NewResponseField): Promise<string> {
    if (typeof taskId !== 'string' || !taskId) throw new TypeError('A response field belongs to a task.');
    if (!field || !field.label?.trim()) throw new TypeError('A response field needs a label.');
    const device = currentDevice();
    const at = device.now().toISOString();
    return mutate(device, 'addResponseField', async (writer) => {
        const held = await all(writer, sqlFor.selectFrom('task_response_fields').select('sort_order').where('task_id', '=', taskId));
        const next = held.reduce((highest, row) => Math.max(highest, row.sort_order ?? 0), -1) + 1;
        return insertRow(device, writer, 'task_response_fields', {
            id: device.createId(),
            task_id: taskId,
            type: field.type,
            label: field.label.trim(),
            description: field.description,
            weight: field.weight,
            required: field.required,
            sort_order: next,
            created_at: at,
            updated_at: at,
        });
    });
}

export async function removeResponseField(fieldId: string): Promise<void> {
    if (typeof fieldId !== 'string' || !fieldId) throw new TypeError('Removing a response field needs the field.');
    const device = currentDevice();
    return mutate(device, 'removeResponseField', async (writer) => {
        for (const row of await all(writer, sqlFor.selectFrom('task_response_field_values').select('id').where('field_id', '=', fieldId))) await deleteRow(device, writer, 'task_response_field_values', row.id);
        await deleteRow(device, writer, 'task_response_fields', fieldId);
    });
}

/** Brings the next sitting of a series forward to be done now, with its entry in the history. */
export async function pullSeriesForward(seriesId: string, input: { originalScheduledDate: Day; choreId: string | null }): Promise<string> {
    if (typeof seriesId !== 'string' || !seriesId || !DAY.test(input?.originalScheduledDate ?? '')) throw new TypeError('Pulling forward needs the series and the day it was due.');
    const device = currentDevice();
    return mutate(device, 'pullSeriesForward', async (writer) => {
        const series = await first(writer, sqlFor.selectFrom('task_series').select('pull_forward_count').where('id', '=', seriesId));
        if (!series) throw new Error('That task series no longer exists.');
        const count = (series.pull_forward_count ?? 0) + 1;
        await updateRow(device, writer, 'task_series', seriesId, { pull_forward_count: count, updated_at: device.now().toISOString() });
        return recordHistory(device, writer, {
            domain: 'tasks',
            actionType: 'task_series_pull_forward',
            summary: `Pulled forward tasks from ${input.originalScheduledDate}`,
            taskSeriesId: seriesId,
            choreId: input.choreId,
            metadata: { originalScheduledDate: input.originalScheduledDate, pullForwardCount: count },
        });
    });
}

/** Takes back the last sitting brought forward. The history keeps that it was. */
export async function undoSeriesPullForward(seriesId: string): Promise<void> {
    if (typeof seriesId !== 'string' || !seriesId) throw new TypeError('Undoing a pull forward needs the series.');
    const device = currentDevice();
    return mutate(device, 'undoSeriesPullForward', async (writer) => {
        const series = await first(writer, sqlFor.selectFrom('task_series').select('pull_forward_count').where('id', '=', seriesId));
        if (!series) throw new Error('That task series no longer exists.');
        await updateRow(device, writer, 'task_series', seriesId, { pull_forward_count: Math.max(0, (series.pull_forward_count ?? 0) - 1), updated_at: device.now().toISOString() });
    });
}

/** Moves the day a series was planned to end to where it now falls, so it reads as on target again. */
export async function catchUpSeriesSchedule(seriesId: string, input: { newPlannedEndDate: Day; currentDayBreakCount: number; choreId: string | null }): Promise<void> {
    if (typeof seriesId !== 'string' || !seriesId || !DAY.test(input?.newPlannedEndDate ?? '')) throw new TypeError('Catching up needs the series and its new end, as YYYY-MM-DD.');
    const device = currentDevice();
    return mutate(device, 'catchUpSeriesSchedule', async (writer) => {
        const at = device.now().toISOString();
        if ((await updateRow(device, writer, 'task_series', seriesId, { planned_end_date: input.newPlannedEndDate, baseline_day_break_count: input.currentDayBreakCount, updated_at: at })) === null) throw new Error('That task series no longer exists.');
        await recordHistory(device, writer, {
            domain: 'tasks',
            actionType: 'task_series_catch_up',
            summary: 'Schedule caught up to current progress',
            taskSeriesId: seriesId,
            choreId: input.choreId,
            metadata: { newPlannedEndDate: input.newPlannedEndDate },
        });
    });
}

/** Removes task series with their tasks and everything on them. Their people and chores stay. */
export async function removeTaskSeries(seriesIds: readonly string[]): Promise<void> {
    const ids = seriesIds.filter((id, index) => typeof id === 'string' && id && seriesIds.indexOf(id) === index);
    if (ids.length === 0) return;
    const device = currentDevice();
    return mutate(device, 'removeTaskSeries', async (writer) => {
        for (const seriesId of ids) {
            // Sub-tasks first, so no task is left pointing at a heading that has gone.
            const tasks = await all(writer, sqlFor.selectFrom('tasks').select(['id', 'indentation_level']).where('task_series_id', '=', seriesId).orderBy('indentation_level', 'desc'));
            for (const task of tasks) await deleteTaskWithItsRows(device, writer, task.id);
            await deleteRow(device, writer, 'task_series', seriesId);
        }
    });
}

/**
 * Copies a task series as a new draft: its details and its tasks in order, with their headings, the responses
 * they ask for and their files, every task back to not started. Whose it is, the chore that brings it up and what
 * it waits on are left for the copy to be given. A file is not copied: the copy's record points at the same one.
 * Answers with the copy's id.
 */
export async function duplicateTaskSeries(seriesId: string): Promise<string> {
    if (typeof seriesId !== 'string' || !seriesId) throw new TypeError('Duplicating needs the series.');
    const device = currentDevice();
    return mutate(device, 'duplicateTaskSeries', async (writer) => {
        const source = await first(writer, sqlFor.selectFrom('task_series').selectAll().where('id', '=', seriesId));
        if (!source) throw new Error('The source task series could not be loaded.');
        const at = device.now().toISOString();
        const copyId = await insertRow(device, writer, 'task_series', {
            id: device.createId(),
            name: source.name ? `${source.name} (copy)` : 'Untitled series (copy)',
            description: source.description ?? '',
            family_member_id: null,
            chore_id: null,
            depends_on_series_id: null,
            start_date: source.start_date,
            target_end_date: source.target_end_date,
            planned_end_date: null,
            baseline_day_break_count: null,
            work_ahead_allowed: source.work_ahead_allowed === 1,
            pull_forward_count: 0,
            break_type: source.break_type,
            break_start_date: source.break_start_date,
            break_delay_value: source.break_delay_value,
            break_delay_unit: source.break_delay_unit,
            created_at: at,
            updated_at: at,
        });

        const tasks = await all(writer, sqlFor.selectFrom('tasks').selectAll().where('task_series_id', '=', seriesId).orderBy('sort_order').orderBy('id'));
        const newIds = new Map(tasks.map((task) => [task.id, device.createId()]));
        const headings = new Set(tasks.map((task) => task.parent_task_id).filter((id): id is string => !!id));
        // Headings before what is under them, so each copy's heading is there when it is made.
        const byDepth = [...tasks].sort((left, right) => (left.indentation_level ?? 0) - (right.indentation_level ?? 0));
        for (const task of byDepth) {
            const taskId = newIds.get(task.id) as string;
            await insertRow(device, writer, 'tasks', {
                id: taskId,
                task_series_id: copyId,
                parent_task_id: task.parent_task_id ? newIds.get(task.parent_task_id) ?? null : null,
                title: task.title,
                notes: task.notes,
                sort_order: task.sort_order,
                indentation_level: task.indentation_level,
                is_day_break: task.is_day_break === 1,
                weight: task.weight,
                specific_time: task.specific_time,
                override_work_ahead: task.override_work_ahead === null ? null : task.override_work_ahead === 1,
                workflow_state: 'not_started',
                last_active_state: 'not_started',
                child_tasks_complete: !headings.has(task.id),
                completed_at: null,
                completed_on: null,
                deferred_until: null,
                noted_until: null,
                is_noted_indefinitely: false,
                created_at: at,
                updated_at: at,
            });
        }

        for (const task of tasks) {
            const taskId = newIds.get(task.id) as string;
            for (const field of await all(writer, sqlFor.selectFrom('task_response_fields').selectAll().where('task_id', '=', task.id).orderBy('sort_order'))) {
                await insertRow(device, writer, 'task_response_fields', {
                    ...toServerForm('task_response_fields', field),
                    id: device.createId(),
                    task_id: taskId,
                    created_at: at,
                    updated_at: at,
                });
            }
            for (const file of await all(writer, sqlFor.selectFrom('task_attachments').selectAll().where('task_id', '=', task.id).orderBy('created_at'))) {
                await insertRow(device, writer, 'task_attachments', {
                    ...toServerForm('task_attachments', file),
                    id: device.createId(),
                    task_id: taskId,
                    created_at: at,
                    updated_at: at,
                });
            }
        }
        return copyId;
    });
}
