import { getLocalDateKey } from '@family-organizer/shared-core';
import { occurrencesBetween, toUtcDay } from '../chores/occurrences';
import type { Day } from '../chores/types';
import { choreStart, repeats, type Scheduled } from '../chores/versions';
import { hasResponseContent, isTaskNoted, latestUpdate as latestOf, sortUpdates, updateTime } from './progress';
import type { SeriesWithTasks, Task, TaskUpdate, TaskWorkflowState } from './types';

// The task bins a parent reviews from: every task across the series, with what was last said about it, whether it
// is late by its chore's days, and whether it has been noted; filtered, sorted, and the hand-ins waiting for review.

/** What the bins need of a series: its name, whose it is, and the days its chore falls on. */
export interface TaskBinSeries {
    id: string;
    name: string;
    startDate: Day | null;
    familyMemberId: string | null;
    chore: Scheduled | null;
}

export interface TaskBinSource {
    series: TaskBinSeries;
    tasks: readonly Task[];
}

export interface TaskBinFilters {
    status?: TaskWorkflowState | 'all';
    familyMemberId?: string | 'all';
    taskSeriesId?: string | 'all';
    showNoted?: boolean;
}

export type TaskBinSort = 'newest' | 'oldest' | 'status';

export interface TaskLatenessInfo {
    kind: 'overdue' | 'submitted_late';
    days: number;
    label: string;
    scheduledDate: Day;
    referenceDate: Day;
}

export interface TaskBinEntry {
    task: Task;
    series: TaskBinSeries;
    latestUpdate: TaskUpdate | null;
    seriesName: string | null;
    isNoted: boolean;
    isOverdue: boolean;
    lateness: TaskLatenessInfo | null;
}

const STATUS_ORDER: Record<TaskWorkflowState, number> = { needs_review: 0, blocked: 1, in_progress: 2, not_started: 3, skipped: 4, done: 5 };

const SUBMITTED_LATE_STATES = new Set<TaskWorkflowState>(['needs_review', 'done']);

interface SeriesScheduleContext {
    startDate: Day;
    anchorDate: Day;
    chore: Scheduled | null;
}

interface SeriesTaskContext {
    schedule: SeriesScheduleContext | null;
    blockIndexByTaskId: Map<string, number>;
    dueDateByBlockIndex: Map<number, Day>;
}

/** Each series with its chore, whose days are what say that a task is late. */
export function taskBinSources(entries: readonly SeriesWithTasks[], chores: ReadonlyArray<Scheduled & { id: string }>): TaskBinSource[] {
    const choresById = new Map(chores.map((chore) => [chore.id, chore]));
    return entries.map(({ series: { id, name, startDate, familyMemberId, choreId }, tasks }) => ({
        series: { id, name, startDate, familyMemberId, chore: (choreId && choresById.get(choreId)) || null },
        tasks,
    }));
}

const dayOf = (date: Date) => toUtcDay(date).toISOString().slice(0, 10);

function addUtcDays(day: Day, days: number): Day {
    const date = new Date(`${day}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
}

function scheduleContext(series: TaskBinSeries): SeriesScheduleContext | null {
    const start = series.chore ? choreStart(series.chore) : null;
    const anchorDate = [series.startDate, start].filter((day): day is Day => !!day).sort().pop() ?? null;
    const startDate = start || anchorDate;
    if (!startDate || !anchorDate) return null;
    return { startDate, anchorDate, chore: series.chore && repeats(series.chore) ? series.chore : null };
}

function blockIndexByTaskId(tasks: readonly Task[]): Map<string, number> {
    const byId = new Map<string, number>();
    let block = 0;
    for (const task of [...tasks].sort((left, right) => left.sortOrder - right.sortOrder)) {
        if (task.isDayBreak) block += 1;
        else byId.set(task.id, block);
    }
    return byId;
}

function dueDatesForBlocks(schedule: SeriesScheduleContext, blockCount: number): Array<Day | null> {
    if (blockCount <= 0) return [];
    if (!schedule.chore) return Array.from({ length: blockCount }, (_, index) => addUtcDays(schedule.anchorDate, index));
    const far = new Date(`${schedule.anchorDate}T00:00:00Z`);
    far.setUTCFullYear(far.getUTCFullYear() + Math.max(5, Math.ceil(blockCount / 24) + 1));
    const occurrences = occurrencesBetween(schedule.chore, new Date(`${schedule.anchorDate}T00:00:00Z`), far);
    return Array.from({ length: blockCount }, (_, index) => {
        const occurrence = occurrences[index];
        return occurrence ? dayOf(occurrence) : null;
    });
}

function seriesContext(source: TaskBinSource): SeriesTaskContext {
    const schedule = scheduleContext(source.series);
    const blocks = blockIndexByTaskId(source.tasks);
    const dueDateByBlockIndex = new Map<number, Day>();
    if (schedule && blocks.size > 0) {
        dueDatesForBlocks(schedule, Math.max(...Array.from(blocks.values())) + 1).forEach((day, index) => {
            if (day) dueDateByBlockIndex.set(index, day);
        });
    }
    return { schedule, blockIndexByTaskId: blocks, dueDateByBlockIndex };
}

/** The day a hand-in counts from: the day it was for, else the day it was made, else the day it was done. */
function submittedReferenceDate(task: Task, state: TaskWorkflowState): Day | null {
    const submission = sortUpdates(task.updates.filter((update) => !update.isDraft)).find((update) => {
        if (update.toState !== state) return false;
        if (hasResponseContent(update)) return true;
        return update.fromState !== state;
    });
    if (submission?.scheduledFor) return submission.scheduledFor;
    if (submission?.createdAt) return getLocalDateKey(new Date(submission.createdAt));
    if (state === 'done' && task.completedOn) return task.completedOn;
    return null;
}

function lateScheduleDays(schedule: SeriesScheduleContext, scheduledDate: Day, referenceDate: Day): number {
    if (referenceDate <= scheduledDate) return 0;
    if (!schedule.chore) {
        const days = (new Date(`${referenceDate}T00:00:00Z`).getTime() - new Date(`${scheduledDate}T00:00:00Z`).getTime()) / 86_400_000;
        return Math.max(0, Math.round(days));
    }
    return occurrencesBetween(schedule.chore, new Date(`${addUtcDays(scheduledDate, 1)}T00:00:00Z`), new Date(`${referenceDate}T00:00:00Z`)).length;
}

function lateness(task: Task, context: SeriesTaskContext, today: Day): TaskLatenessInfo | null {
    const block = context.blockIndexByTaskId.get(task.id);
    if (block == null || !context.schedule) return null;
    const scheduledDate = context.dueDateByBlockIndex.get(block);
    if (!scheduledDate) return null;

    const state = task.workflowState;
    const submitted = SUBMITTED_LATE_STATES.has(state);
    const referenceDate = submitted ? submittedReferenceDate(task, state) : today;
    if (!referenceDate) return null;

    const days = lateScheduleDays(context.schedule, scheduledDate, referenceDate);
    if (days <= 0) return null;
    const unit = days === 1 ? 'day' : 'days';
    return submitted
        ? { kind: 'submitted_late', days, label: `submitted ${days} ${unit} late`, scheduledDate, referenceDate }
        : { kind: 'overdue', days, label: `${days} ${unit} overdue`, scheduledDate, referenceDate };
}

/** Every task of the series given, as a bin entry on the family's `today`, with the filters applied. */
export function buildTaskBinEntries(sources: readonly TaskBinSource[], filters: TaskBinFilters, today: Day): TaskBinEntry[] {
    const entries: TaskBinEntry[] = [];
    for (const source of sources) {
        const { series } = source;
        const context = seriesContext(source);
        if (filters.familyMemberId && filters.familyMemberId !== 'all' && series.familyMemberId !== filters.familyMemberId) continue;
        if (filters.taskSeriesId && filters.taskSeriesId !== 'all' && series.id !== filters.taskSeriesId) continue;
        for (const task of source.tasks) {
            if (filters.status && filters.status !== 'all' && task.workflowState !== filters.status) continue;
            const noted = isTaskNoted(task, today);
            if (noted && !filters.showNoted) continue;
            const late = lateness(task, context, today);
            entries.push({ task, series, latestUpdate: latestOf(task), seriesName: series.name || null, isNoted: noted, isOverdue: late !== null, lateness: late });
        }
    }
    return entries;
}

const entryTime = (entry: TaskBinEntry) => (entry.latestUpdate ? updateTime(entry.latestUpdate) || 0 : 0);

export function sortTaskBinEntries(entries: readonly TaskBinEntry[], sort: TaskBinSort): TaskBinEntry[] {
    const sorted = [...entries];
    if (sort === 'newest') sorted.sort((a, b) => entryTime(b) - entryTime(a));
    else if (sort === 'oldest') sorted.sort((a, b) => entryTime(a) - entryTime(b));
    else
        sorted.sort((a, b) => {
            const order = (STATUS_ORDER[a.task.workflowState] ?? 99) - (STATUS_ORDER[b.task.workflowState] ?? 99);
            return order !== 0 ? order : entryTime(b) - entryTime(a);
        });
    return sorted;
}

/**
 * Everything handed in that a parent has not yet looked at, the longest-waiting first. Unlike needing attention,
 * which is about lateness, this is about a hand-in sitting unanswered, so a noted task still belongs here.
 */
export function reviewQueue(entries: readonly TaskBinEntry[]): TaskBinEntry[] {
    return entries.filter((entry) => !entry.task.isDayBreak && entry.task.workflowState === 'needs_review').sort((a, b) => entryTime(a) - entryTime(b));
}

/** How many tasks are waiting for review. */
export function countTasksNeedingReview(tasks: readonly Pick<Task, 'workflowState' | 'isDayBreak'>[]): number {
    return tasks.filter((task) => !task.isDayBreak && task.workflowState === 'needs_review').length;
}

/** What is late, beside everything. Late tasks that were noted are left out unless `showNoted` asks for them. */
export function groupByAttention(entries: readonly TaskBinEntry[], { showNoted = false } = {}): { needsAttention: TaskBinEntry[]; all: readonly TaskBinEntry[] } {
    return { needsAttention: entries.filter((entry) => entry.isOverdue && (showNoted || !entry.isNoted)), all: entries };
}
