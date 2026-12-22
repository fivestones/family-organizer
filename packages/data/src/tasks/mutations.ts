import type { Day } from '../chores/types';
import type { Scheduled } from '../chores/versions';
import { nextOccurrence } from '../chores/occurrences';
import { currentDevice } from '../powersync/current';
import { recordHistory } from '../powersync/history';
import { mutate } from '../powersync/mutate';
import { insertRow, updateRow } from '../powersync/rows';
import { all, first, sqlFor, type Writer } from '../powersync/sql';
import type { Device } from '../powersync/device';
import { derivedParentState, isTaskWorkflowState, taskStatusLabel } from './progress';
import type { TaskActiveState, TaskRestoreTiming, TaskWorkflowState } from './types';

// Moving a task on: to a new state, with what was said or handed in, as one step in its history. A task with
// sub-tasks follows them: when the last is done it is done, and so on up.

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A file already in object storage, handed in or attached to an update. */
export interface TaskFileInput {
    id: string;
    name: string;
    type: string;
    url: string;
    kind?: string | null;
    sizeBytes?: number | null;
    width?: number | null;
    height?: number | null;
    durationSec?: number | null;
    thumbnailUrl?: string | null;
    thumbnailWidth?: number | null;
    thumbnailHeight?: number | null;
    blurhash?: string | null;
    waveformPeaks?: number[] | null;
}

/** What was handed in for one response field. Naming an existing value changes it rather than adding one. */
export interface TaskResponseValueInput {
    fieldId: string;
    existingValueId?: string | null;
    richTextContent?: string | null;
    fileUrl?: string | null;
    fileName?: string | null;
    fileType?: string | null;
    fileSizeBytes?: number | null;
    thumbnailUrl?: string | null;
}

export interface TaskGradeInput {
    numericValue: number;
    displayValue: string;
    gradeTypeId: string;
    isProvisional: boolean;
}

export interface TaskProgressInput {
    taskId: string;
    nextState: TaskWorkflowState;
    /** The day the task was showing on. */
    day: Day;
    note?: string | null;
    /** Whose work it is: the series' owner, or whoever is doing it. */
    affectedMemberId?: string | null;
    /** For a task taken out of a bucket: back into the queue now, or on its chore's next day. */
    restoreTiming?: TaskRestoreTiming | null;
    /** The chore's schedule, to find its next day. */
    schedule?: Scheduled | null;
    /** The day to look for the next one from. */
    referenceDate?: Date | null;
    attachments?: readonly TaskFileInput[];
    responseValues?: readonly TaskResponseValueInput[];
    grade?: TaskGradeInput | null;
    /** A response still being written: saved, but moving nothing and recorded nowhere else. */
    isDraft?: boolean;
    seriesId?: string | null;
    choreId?: string | null;
    /** The hand-in a parent's feedback answers. */
    replyToId?: string | null;
}

interface TaskState {
    id: string;
    parentId: string | null;
    title: string;
    workflowState: TaskWorkflowState;
    lastActiveState: TaskActiveState;
    childTasksComplete: boolean;
    completedAt: string | null;
    completedOn: string | null;
    deferredUntil: string | null;
}

function checked(input: TaskProgressInput): TaskProgressInput {
    if (!input || typeof input.taskId !== 'string' || !input.taskId) throw new TypeError('A task update needs the task it is for.');
    if (!isTaskWorkflowState(input.nextState)) throw new TypeError('A task update needs a state to move the task to.');
    if (typeof input.day !== 'string' || !DAY.test(input.day)) throw new TypeError('A task update needs the day it is for, as YYYY-MM-DD.');
    return input;
}

/** The series' tasks as they stand inside the transaction, so what follows from one change is worked out from the next. */
async function seriesState(writer: Writer, taskId: string): Promise<Map<string, TaskState>> {
    const target = await first(writer, sqlFor.selectFrom('tasks').select('task_series_id').where('id', '=', taskId));
    if (!target?.task_series_id) throw new Error('That task no longer exists.');
    const rows = await all(writer, sqlFor.selectFrom('tasks').selectAll().where('task_series_id', '=', target.task_series_id));
    return new Map(
        rows.map((row) => [
            row.id,
            {
                id: row.id,
                parentId: row.parent_task_id,
                title: row.title ?? '',
                workflowState: isTaskWorkflowState(row.workflow_state) ? row.workflow_state : 'not_started',
                lastActiveState: row.last_active_state === 'in_progress' ? 'in_progress' : 'not_started',
                childTasksComplete: row.child_tasks_complete !== 0,
                completedAt: row.completed_at,
                completedOn: row.completed_on,
                deferredUntil: row.deferred_until,
            },
        ])
    );
}

/** Brings each heading above a changed task into line with its sub-tasks. */
async function followParents(device: Device, writer: Writer, tasks: Map<string, TaskState>, fromId: string, at: string, day: Day): Promise<void> {
    let parentId = tasks.get(fromId)?.parentId ?? null;
    for (let depth = 0; parentId && depth < 50; depth++) {
        const parent = tasks.get(parentId);
        if (!parent) break;
        const id = parentId;
        const children = Array.from(tasks.values()).filter((task) => task.parentId === id);
        const allFinished = children.length > 0 && children.every((child) => child.workflowState === 'done' && child.childTasksComplete);
        const state = derivedParentState(children);
        const wasDone = parent.workflowState === 'done';
        const done = state === 'done';
        parent.childTasksComplete = allFinished;
        parent.lastActiveState = state === 'not_started' || state === 'in_progress' ? state : parent.lastActiveState;
        parent.workflowState = state;
        parent.deferredUntil = null;
        parent.completedAt = done ? (wasDone ? parent.completedAt : at) : null;
        parent.completedOn = done ? (wasDone ? parent.completedOn : day) : null;
        await updateRow(device, writer, 'tasks', parent.id, {
            child_tasks_complete: allFinished,
            workflow_state: state,
            last_active_state: parent.lastActiveState,
            deferred_until: null,
            completed_at: parent.completedAt,
            completed_on: parent.completedOn,
        });
        parentId = parent.parentId;
    }
}

const dayOf = (date: Date) => date.toISOString().slice(0, 10);

/** One task's step, inside a transaction that may hold others. Answers with the update's id. */
async function writeProgress(device: Device, writer: Writer, tasks: Map<string, TaskState>, input: TaskProgressInput): Promise<string> {
    const task = tasks.get(input.taskId);
    if (!task) throw new Error('That task no longer exists.');
    const at = device.now().toISOString();
    const fromState = task.workflowState;
    const toState = input.nextState;
    const active = toState === 'not_started' || toState === 'in_progress';
    const nextActive: TaskActiveState = active ? toState : task.lastActiveState;
    // Put back for the chore's next day: out of the queue until then.
    let deferredUntil: string | null = null;
    if (active && input.restoreTiming === 'next_scheduled' && input.schedule) {
        const next = nextOccurrence(input.schedule, input.referenceDate ?? device.now(), false);
        deferredUntil = next ? dayOf(next) : null;
    }
    const note = input.note?.trim() || null;
    const updateId = device.createId();

    await insertRow(device, writer, 'task_updates', {
        id: updateId,
        task_id: task.id,
        actor_id: device.principal.familyMemberId,
        affected_person_id: input.affectedMemberId ?? null,
        reply_to_id: input.replyToId ?? null,
        from_state: fromState,
        to_state: toState,
        note,
        is_draft: input.isDraft === true,
        scheduled_for: input.day,
        restore_timing: input.restoreTiming ?? null,
        grade_type_id: input.grade?.gradeTypeId ?? null,
        grade_numeric_value: input.grade?.numericValue ?? null,
        grade_display_value: input.grade?.displayValue ?? null,
        grade_is_provisional: input.grade ? input.grade.isProvisional : null,
        created_at: at,
        updated_at: at,
    });
    for (const file of input.attachments ?? []) {
        await insertRow(device, writer, 'task_update_attachments', {
            id: file.id,
            update_id: updateId,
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
    }
    for (const value of input.responseValues ?? []) {
        const content = {
            update_id: updateId,
            rich_text_content: value.richTextContent ?? null,
            file_url: value.fileUrl ?? null,
            file_name: value.fileName ?? null,
            file_type: value.fileType ?? null,
            file_size_bytes: value.fileSizeBytes ?? null,
            thumbnail_url: value.thumbnailUrl ?? null,
            updated_at: at,
        };
        if (!value.existingValueId || (await updateRow(device, writer, 'task_response_field_values', value.existingValueId, content)) === null) {
            await insertRow(device, writer, 'task_response_field_values', { id: value.existingValueId || device.createId(), field_id: value.fieldId, ...content, created_at: at });
        }
    }

    // A draft moves nothing and goes in no history.
    if (input.isDraft) return updateId;

    const done = toState === 'done';
    task.workflowState = toState;
    task.lastActiveState = done ? task.lastActiveState : nextActive;
    task.deferredUntil = done ? null : deferredUntil;
    task.completedAt = done ? (fromState === 'done' ? task.completedAt : at) : null;
    task.completedOn = done ? (fromState === 'done' ? task.completedOn : input.day) : null;
    await updateRow(device, writer, 'tasks', task.id, {
        workflow_state: toState,
        last_active_state: task.lastActiveState,
        deferred_until: task.deferredUntil,
        completed_at: task.completedAt,
        completed_on: task.completedOn,
    });

    const label = task.title.trim() || 'Task';
    const summary =
        input.restoreTiming && active
            ? `Restored "${label}" to ${taskStatusLabel(toState)}`
            : done
              ? `Marked "${label}" done`
              : fromState === toState
                ? `Updated "${label}"`
                : `Moved "${label}" to ${taskStatusLabel(toState)}`;
    await recordHistory(device, writer, {
        domain: 'tasks',
        actionType: input.restoreTiming ? 'task_restored' : 'task_progress_updated',
        summary,
        affectedMemberIds: [input.affectedMemberId],
        taskSeriesId: input.seriesId ?? null,
        taskId: task.id,
        choreId: input.choreId ?? null,
        scheduledFor: input.day,
        restoreTiming: input.restoreTiming ?? null,
        metadata: {
            taskUpdateId: updateId,
            replyToUpdateId: input.replyToId ?? null,
            fromState,
            toState,
            note,
            taskText: label,
            ...(input.grade ? { gradeDisplayValue: input.grade.displayValue, gradeIsProvisional: input.grade.isProvisional } : {}),
        },
        attachments: input.attachments,
    });

    await followParents(device, writer, tasks, task.id, at, input.day);
    return updateId;
}

/** Moves a task on, records it, and brings any headings above it into line. Answers with the update's id. */
export async function updateTaskProgress(input: TaskProgressInput): Promise<string> {
    const step = checked(input);
    const device = currentDevice();
    return mutate(device, 'updateTaskProgress', async (writer) => writeProgress(device, writer, await seriesState(writer, step.taskId), step));
}

/**
 * Moves several tasks of one series on in the same way, as one change: each sees what the ones before it did, so a
 * heading over all of them ends as they leave it. Answers with each update's id.
 */
export async function updateTasksProgress(taskIds: readonly string[], step: Omit<TaskProgressInput, 'taskId'>): Promise<string[]> {
    const ids = Array.from(new Set(taskIds));
    if (ids.length === 0) return [];
    for (const id of ids) checked({ ...step, taskId: id });
    const device = currentDevice();
    return mutate(device, 'updateTasksProgress', async (writer) => {
        const tasks = await seriesState(writer, ids[0] as string);
        const updateIds: string[] = [];
        for (const id of ids) updateIds.push(await writeProgress(device, writer, tasks, { ...step, taskId: id }));
        return updateIds;
    });
}

/** Stops an overdue task asking for attention until a day, or for good. */
export async function noteTask(taskId: string, until: { day: Day } | 'indefinitely'): Promise<void> {
    if (typeof taskId !== 'string' || !taskId) throw new TypeError('Noting needs the task.');
    if (until !== 'indefinitely' && !(until && DAY.test(until.day))) throw new TypeError('A task is noted until a day, as YYYY-MM-DD, or indefinitely.');
    const device = currentDevice();
    const changes = until === 'indefinitely' ? { noted_until: null, is_noted_indefinitely: true } : { noted_until: until.day, is_noted_indefinitely: false };
    return mutate(device, 'noteTask', async (writer) => {
        if ((await updateRow(device, writer, 'tasks', taskId, changes)) === null) throw new Error('That task no longer exists.');
    });
}

/** Lets a noted task ask for attention again. */
export async function clearTaskNote(taskId: string): Promise<void> {
    if (typeof taskId !== 'string' || !taskId) throw new TypeError('Clearing a note needs the task.');
    const device = currentDevice();
    return mutate(device, 'clearTaskNote', async (writer) => {
        if ((await updateRow(device, writer, 'tasks', taskId, { noted_until: null, is_noted_indefinitely: false })) === null) throw new Error('That task no longer exists.');
    });
}

/** Saves response values into a draft update as they are typed. */
export async function saveDraftResponses(updateId: string, values: readonly TaskResponseValueInput[]): Promise<void> {
    if (typeof updateId !== 'string' || !updateId) throw new TypeError('Saving a draft needs the draft update.');
    const device = currentDevice();
    const at = device.now().toISOString();
    return mutate(device, 'saveDraftResponses', async (writer) => {
        for (const value of values) {
            const content = {
                update_id: updateId,
                rich_text_content: value.richTextContent ?? null,
                file_url: value.fileUrl ?? null,
                file_name: value.fileName ?? null,
                file_type: value.fileType ?? null,
                file_size_bytes: value.fileSizeBytes ?? null,
                thumbnail_url: value.thumbnailUrl ?? null,
                updated_at: at,
            };
            if (!value.existingValueId || (await updateRow(device, writer, 'task_response_field_values', value.existingValueId, content)) === null) {
                await insertRow(device, writer, 'task_response_field_values', { id: value.existingValueId || device.createId(), field_id: value.fieldId, ...content, created_at: at });
            }
        }
    });
}
