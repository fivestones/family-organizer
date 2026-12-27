import { currentDevice } from '../powersync/current';
import { useLiveRead } from '../powersync/live';
import type { ClientDatabase } from '../powersync/schema';
import { all, flag, fromJson, optionalFlag, sqlFor, toMinutes, type Reader } from '../powersync/sql';
import type { QueryResult, ReadOptions } from '../query-result';
import { isTaskActiveState, isTaskWorkflowState } from './progress';
import type { SeriesWithTasks, Task, TaskFile, TaskResponseField, TaskResponseFieldType, TaskResponseValue, TaskSeries, TaskUpdate } from './types';

// Task series as a device reads them: each with its tasks in order, and each task with its files, the responses
// it asks for, and its updates with what was handed in. Several flat reads at one moment, put together here.

type SeriesRow = ClientDatabase['task_series'];
type TaskRow = ClientDatabase['tasks'];
type FileRow = ClientDatabase['task_attachments'];
type FieldRow = ClientDatabase['task_response_fields'];
type UpdateRow = ClientDatabase['task_updates'];
type UpdateFileRow = ClientDatabase['task_update_attachments'];
type ValueRow = ClientDatabase['task_response_field_values'];

export interface RawTaskSeries {
    series: SeriesRow[];
    tasks: TaskRow[];
    files: FileRow[];
    fields: FieldRow[];
    updates: UpdateRow[];
    updateFiles: UpdateFileRow[];
    values: ValueRow[];
}

export const TASK_TABLES = ['task_series', 'tasks', 'task_attachments', 'task_response_fields', 'task_updates', 'task_update_attachments', 'task_response_field_values'] as const;

/** Every series and everything on its tasks, at one moment. */
export async function readTaskSeries(reader: Reader): Promise<RawTaskSeries> {
    return {
        series: await all<SeriesRow>(reader, sqlFor.selectFrom('task_series').selectAll().orderBy('created_at').orderBy('id')),
        tasks: await all<TaskRow>(reader, sqlFor.selectFrom('tasks').selectAll().orderBy('task_series_id').orderBy('sort_order').orderBy('id')),
        files: await all<FileRow>(reader, sqlFor.selectFrom('task_attachments').selectAll().orderBy('created_at').orderBy('id')),
        fields: await all<FieldRow>(reader, sqlFor.selectFrom('task_response_fields').selectAll().orderBy('sort_order').orderBy('id')),
        updates: await all<UpdateRow>(reader, sqlFor.selectFrom('task_updates').selectAll().orderBy('created_at').orderBy('id')),
        updateFiles: await all<UpdateFileRow>(reader, sqlFor.selectFrom('task_update_attachments').selectAll().orderBy('created_at').orderBy('id')),
        values: await all<ValueRow>(reader, sqlFor.selectFrom('task_response_field_values').selectAll().orderBy('created_at').orderBy('id')),
    };
}

function toSeries(row: SeriesRow): TaskSeries {
    return {
        id: row.id,
        name: row.name ?? '',
        description: row.description,
        familyMemberId: row.family_member_id,
        choreId: row.chore_id,
        dependsOnSeriesId: row.depends_on_series_id,
        startDate: row.start_date,
        targetEndDate: row.target_end_date,
        plannedEndDate: row.planned_end_date,
        baselineDayBreakCount: row.baseline_day_break_count,
        workAheadAllowed: flag(row.work_ahead_allowed),
        pullForwardCount: row.pull_forward_count ?? 0,
        pulledForwardOn: row.pulled_forward_on,
        breakType: row.break_type,
        breakStartDate: row.break_start_date,
        breakDelayValue: row.break_delay_value,
        breakDelayUnit: row.break_delay_unit,
        createdAt: row.created_at ?? '',
        updatedAt: row.updated_at ?? '',
    };
}

function toFile(row: FileRow | UpdateFileRow): TaskFile {
    const peaks = fromJson(row.waveform_peaks);
    return {
        id: row.id,
        name: row.name ?? '',
        type: row.type ?? '',
        url: row.url ?? '',
        kind: row.kind,
        sizeBytes: row.size_bytes,
        width: row.width,
        height: row.height,
        durationSec: row.duration_sec,
        thumbnailUrl: row.thumbnail_url,
        thumbnailWidth: row.thumbnail_width,
        thumbnailHeight: row.thumbnail_height,
        blurhash: row.blurhash,
        waveformPeaks: Array.isArray(peaks) ? peaks.filter((value): value is number => typeof value === 'number') : null,
        createdAt: row.created_at ?? '',
    };
}

const FIELD_TYPES: readonly TaskResponseFieldType[] = ['rich_text', 'photo', 'video', 'audio', 'file'];

function toField(row: FieldRow): TaskResponseField {
    return {
        id: row.id,
        taskId: row.task_id ?? '',
        type: FIELD_TYPES.includes(row.type as TaskResponseFieldType) ? (row.type as TaskResponseFieldType) : 'rich_text',
        label: row.label ?? '',
        description: row.description,
        weight: row.weight ?? 0,
        required: flag(row.required),
        sortOrder: row.sort_order ?? 0,
    };
}

function toValue(row: ValueRow): TaskResponseValue {
    return {
        id: row.id,
        updateId: row.update_id ?? '',
        fieldId: row.field_id ?? '',
        richTextContent: row.rich_text_content,
        fileUrl: row.file_url,
        fileName: row.file_name,
        fileType: row.file_type,
        fileSizeBytes: row.file_size_bytes,
        thumbnailUrl: row.thumbnail_url,
    };
}

function group<Row, Key extends keyof Row>(rows: readonly Row[], key: Key): Map<string, Row[]> {
    const groups = new Map<string, Row[]>();
    for (const row of rows) {
        const value = row[key];
        if (typeof value !== 'string') continue;
        const list = groups.get(value) ?? [];
        list.push(row);
        groups.set(value, list);
    }
    return groups;
}

export function toSeriesWithTasks(raw: RawTaskSeries): SeriesWithTasks[] {
    const filesOf = group(raw.files, 'task_id');
    const fieldsOf = group(raw.fields, 'task_id');
    const updatesOf = group(raw.updates, 'task_id');
    const updateFilesOf = group(raw.updateFiles, 'update_id');
    const valuesOf = group(raw.values, 'update_id');
    const tasksOf = group(raw.tasks, 'task_series_id');

    const toUpdate = (row: UpdateRow): TaskUpdate => ({
        id: row.id,
        taskId: row.task_id ?? '',
        actorId: row.actor_id,
        affectedPersonId: row.affected_person_id,
        replyToId: row.reply_to_id,
        fromState: isTaskWorkflowState(row.from_state) ? row.from_state : 'not_started',
        toState: isTaskWorkflowState(row.to_state) ? row.to_state : 'not_started',
        note: row.note,
        isDraft: flag(row.is_draft),
        scheduledFor: row.scheduled_for ?? '',
        restoreTiming: row.restore_timing === 'now' || row.restore_timing === 'next_scheduled' ? row.restore_timing : null,
        gradeTypeId: row.grade_type_id,
        gradeNumericValue: row.grade_numeric_value,
        gradeDisplayValue: row.grade_display_value,
        gradeIsProvisional: optionalFlag(row.grade_is_provisional),
        createdAt: row.created_at ?? '',
        attachments: (updateFilesOf.get(row.id) ?? []).map(toFile),
        responseValues: (valuesOf.get(row.id) ?? []).map(toValue),
    });

    const toTask = (row: TaskRow): Task => ({
        id: row.id,
        seriesId: row.task_series_id ?? '',
        parentId: row.parent_task_id,
        title: row.title ?? '',
        notes: row.notes,
        sortOrder: row.sort_order ?? 0,
        indentationLevel: row.indentation_level ?? 0,
        isDayBreak: flag(row.is_day_break),
        weight: row.weight,
        specificTime: toMinutes(row.specific_time),
        overrideWorkAhead: optionalFlag(row.override_work_ahead),
        workflowState: isTaskWorkflowState(row.workflow_state) ? row.workflow_state : 'not_started',
        lastActiveState: isTaskActiveState(row.last_active_state) ? row.last_active_state : 'not_started',
        childTasksComplete: row.child_tasks_complete === null ? true : flag(row.child_tasks_complete),
        completedAt: row.completed_at,
        completedOn: row.completed_on,
        deferredUntil: row.deferred_until,
        notedUntil: row.noted_until,
        isNotedIndefinitely: flag(row.is_noted_indefinitely),
        createdAt: row.created_at ?? '',
        attachments: (filesOf.get(row.id) ?? []).map(toFile),
        responseFields: (fieldsOf.get(row.id) ?? []).map(toField),
        updates: (updatesOf.get(row.id) ?? []).map(toUpdate),
    });

    return raw.series.map((row) => ({ series: toSeries(row), tasks: (tasksOf.get(row.id) ?? []).map(toTask) }));
}

const NONE: SeriesWithTasks[] = [];

/** Live. Every task series with its tasks. */
export function useTaskSeriesWithTasks(options?: ReadOptions): QueryResult<SeriesWithTasks[]> {
    return useLiveRead(currentDevice().db, TASK_TABLES, readTaskSeries, toSeriesWithTasks, NONE, [], options);
}

/** The series whose next tasks may be done early, with their tasks. */
export async function readWorkAheadSeries(reader: Reader): Promise<RawTaskSeries> {
    const series = await all<SeriesRow>(reader, sqlFor.selectFrom('task_series').selectAll().where('work_ahead_allowed', '=', 1).where('chore_id', 'is not', null).orderBy('created_at').orderBy('id'));
    const ids = series.map((row) => row.id);
    const tasks = ids.length > 0 ? await all<TaskRow>(reader, sqlFor.selectFrom('tasks').selectAll().where('task_series_id', 'in', ids).orderBy('task_series_id').orderBy('sort_order').orderBy('id')) : [];
    return { series, tasks, files: [], fields: [], updates: [], updateFiles: [], values: [] };
}

/** Live. The series whose next tasks may be done early, for a screen that only offers that: their tasks come without files, updates or what they ask for. */
export function useWorkAheadSeries(options?: ReadOptions): QueryResult<SeriesWithTasks[]> {
    return useLiveRead(currentDevice().db, ['task_series', 'tasks'], readWorkAheadSeries, toSeriesWithTasks, NONE, [], options);
}

type ChoreSeriesRow = Pick<SeriesRow, 'id' | 'chore_id'>;

export const readChoreSeries = (reader: Reader): Promise<ChoreSeriesRow[]> =>
    all<ChoreSeriesRow>(reader, sqlFor.selectFrom('task_series').select(['id', 'chore_id']).where('chore_id', 'is not', null).orderBy('created_at').orderBy('id'));

/** The ids of each chore's series, by the chore. */
export function toChoreSeries(rows: readonly ChoreSeriesRow[]): ReadonlyMap<string, readonly string[]> {
    return new Map(Array.from(group(rows, 'chore_id'), ([choreId, series]) => [choreId, series.map((row) => row.id)]));
}

const NO_CHORE_SERIES: ReadonlyMap<string, readonly string[]> = new Map();

/** Live. Which task series each chore has, without reading a task: enough for a screen that only leads to them. */
export function useChoreSeries(options?: ReadOptions): QueryResult<ReadonlyMap<string, readonly string[]>> {
    return useLiveRead(currentDevice().db, ['task_series'], readChoreSeries, toChoreSeries, NO_CHORE_SERIES, [], options);
}
