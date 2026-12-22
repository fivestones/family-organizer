import { getLocalDateKey, getTodayKey } from '@family-organizer/shared-core';
import { occurrencesBetween, toUtcDay } from '../chores/occurrences';
import type { Day } from '../chores/types';
import { choreStart, repeats, type Scheduled } from '../chores/versions';
import { isTaskDone, splitTaskDayBlocks } from './progress';
import { tasksForDate } from './scheduler';
import type { Task } from './types';

// A series against its chore's calendar: the days its sittings were planned for, the days they now fall on, how far
// ahead or behind that leaves it, and whether another sitting may be brought forward.

/** The chore's days, and the day the series starts. */
export interface SeriesSchedule {
    chore: Scheduled;
    seriesStartDate: Day | null;
}

export interface TaskDayBlock {
    index: number;
    tasks: Task[];
}

export function taskDayBlocks(tasks: readonly Task[]): TaskDayBlock[] {
    return splitTaskDayBlocks(tasks).map((block, index) => ({ index, tasks: block }));
}

export const countTaskDayBlocks = (tasks: readonly Task[]) => taskDayBlocks(tasks).length;

export function countCompletedTaskDayBlocks(tasks: readonly Task[]): number {
    return taskDayBlocks(tasks).filter((block) => block.tasks.length > 0 && block.tasks.every(isTaskDone)).length;
}

/** The first sitting not finished, or the number of sittings when all are. */
export function currentTaskDayBlockIndex(tasks: readonly Task[]): number {
    const blocks = taskDayBlocks(tasks);
    const index = blocks.findIndex((block) => block.tasks.some((task) => !isTaskDone(task)));
    return index === -1 ? blocks.length : index;
}

const dayOf = (date: Date) => toUtcDay(date).toISOString().slice(0, 10);

/** Today, or the series' start day when that is later: where its queue rolls from. */
function anchorDate(seriesStartDate: Day | null): Date {
    const today = toUtcDay(new Date());
    if (seriesStartDate) {
        const start = toUtcDay(seriesStartDate);
        if (start.getTime() > today.getTime()) return start;
    }
    return today;
}

/** The chore's `n`th day from the anchor, counting from nought. */
function nthOccurrence(schedule: SeriesSchedule, n: number): Date | null {
    if (!repeats(schedule.chore) || n < 0) return null;
    const anchor = anchorDate(schedule.seriesStartDate);
    const far = new Date(anchor.getTime());
    far.setFullYear(far.getFullYear() + 5);
    const occurrence = occurrencesBetween(schedule.chore, anchor, far)[n];
    return occurrence ? toUtcDay(occurrence) : null;
}

/** The day the last sitting falls on, from the anchor, with nothing yet done. */
export function plannedEndDate(schedule: SeriesSchedule, totalTaskDays: number): Day | null {
    if (totalTaskDays <= 0) return null;
    const last = nthOccurrence(schedule, totalTaskDays - 1);
    return last ? dayOf(last) : null;
}

/** The day the last sitting now falls on, given what is done and what has been brought forward. */
export function liveProjectedEndDate(schedule: SeriesSchedule, totalTaskDays: number, completedTaskDays: number, pullForwardCount: number): Day | null {
    const remaining = totalTaskDays - completedTaskDays;
    if (remaining <= 0) return null;
    const last = nthOccurrence(schedule, completedTaskDays + pullForwardCount + remaining - 1);
    return last ? dayOf(last) : null;
}

export interface ScheduleDrift {
    status: 'on_target' | 'ahead' | 'behind';
    /** In the chore's days, not calendar days. */
    days: number;
    label: string;
}

/** How far the live end is from the planned one, in the chore's days. */
export function scheduleDrift(planned: Day | null, live: Day | null, schedule: SeriesSchedule): ScheduleDrift {
    const onTarget: ScheduleDrift = { status: 'on_target', days: 0, label: 'On target' };
    if (!planned || !live || planned === live || !repeats(schedule.chore)) return onTarget;
    const [earlier, later] = planned < live ? [planned, live] : [live, planned];
    const from = toUtcDay(earlier);
    from.setUTCDate(from.getUTCDate() + 1);
    const days = occurrencesBetween(schedule.chore, from, toUtcDay(later)).length;
    const unit = days === 1 ? '1 day' : `${days} days`;
    return live < planned ? { status: 'ahead', days, label: `${unit} ahead` } : { status: 'behind', days, label: `${unit} behind` };
}

/** Whether another sitting may be brought forward: the series allows it, and there is one after the current. */
export function canPullForward(workAheadAllowed: boolean, tasks: readonly Task[], pullForwardCount: number): boolean {
    if (!workAheadAllowed) return false;
    return currentTaskDayBlockIndex(tasks) + pullForwardCount < taskDayBlocks(tasks).length - 1;
}

/** The day the next sitting that could be brought forward was due. */
export function nextPullableDate(schedule: SeriesSchedule, tasks: readonly Task[], pullForwardCount: number): Day | null {
    const next = currentTaskDayBlockIndex(tasks) + pullForwardCount + 1;
    if (next >= taskDayBlocks(tasks).length) return null;
    const occurrence = nthOccurrence(schedule, next);
    return occurrence ? dayOf(occurrence) : null;
}

/** Whether every task showing today is out of the queue: done, or stuck, passed over or handed in. */
export function areTodayTasksFinished(todayTasks: readonly Task[]): boolean {
    return todayTasks.length > 0 && todayTasks.every((task) => task.workflowState !== 'not_started' && task.workflowState !== 'in_progress');
}

export interface TaskSchedulePreview {
    /** The day it was planned for, counting the chore's days from the series' start. */
    plannedDateKey: Day | null;
    /** The day the rolling queue now puts it on. */
    projectedDateKey: Day | null;
    completedDateKey: Day | null;
}

/**
 * The editor's dates for each task: planned, as the chore's days fall from the series' start, and projected, by
 * asking the same scheduler the checklist uses which day shows it.
 */
export function taskSchedulePreview(schedule: SeriesSchedule, tasks: readonly Task[], pullForwardCount = 0): Record<string, TaskSchedulePreview> {
    if (!repeats(schedule.chore)) return {};
    const blocks = taskDayBlocks(tasks);
    if (blocks.length === 0) return {};

    const result: Record<string, TaskSchedulePreview> = {};
    for (const task of tasks) {
        const completedDateKey = isTaskDone(task) ? task.completedOn || (task.completedAt ? getLocalDateKey(new Date(task.completedAt)) : null) : null;
        result[task.id] = { plannedDateKey: null, projectedDateKey: null, completedDateKey };
    }

    const plannedAnchor = toUtcDay(schedule.seriesStartDate || choreStart(schedule.chore));
    const plannedFar = new Date(plannedAnchor.getTime());
    plannedFar.setUTCFullYear(plannedFar.getUTCFullYear() + 5);
    const planned = occurrencesBetween(schedule.chore, plannedAnchor, plannedFar);
    blocks.forEach((block, index) => {
        const occurrence = planned[index];
        if (!occurrence) return;
        for (const task of block.tasks) {
            const entry = result[task.id];
            if (entry) entry.plannedDateKey = dayOf(occurrence);
        }
    });

    const today = toUtcDay(`${getTodayKey()}T00:00:00Z`);
    const seriesStart = schedule.seriesStartDate ? toUtcDay(schedule.seriesStartDate) : null;
    const liveAnchor = seriesStart && seriesStart.getTime() > today.getTime() ? seriesStart : today;
    const liveFar = new Date(liveAnchor.getTime());
    liveFar.setUTCFullYear(liveFar.getUTCFullYear() + 5);
    const candidates = new Map<string, Date>();
    if (pullForwardCount > 0 || occurrencesBetween(schedule.chore, liveAnchor, liveAnchor).length > 0) candidates.set(dayOf(liveAnchor), liveAnchor);
    for (const occurrence of occurrencesBetween(schedule.chore, liveAnchor, liveFar)) {
        candidates.set(dayOf(occurrence), toUtcDay(occurrence));
        if (candidates.size >= blocks.length + Math.max(0, pullForwardCount) + 8) break;
    }
    for (const candidate of Array.from(candidates.values())) {
        for (const task of tasksForDate(tasks, schedule.chore, candidate, schedule.seriesStartDate, pullForwardCount)) {
            const entry = result[task.id];
            if (entry && !entry.projectedDateKey) entry.projectedDateKey = dayOf(candidate);
        }
    }
    return result;
}
