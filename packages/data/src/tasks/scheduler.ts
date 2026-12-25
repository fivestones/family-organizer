import { occurrencesBetween, toUtcDay } from '../chores/occurrences';
import type { Day } from '../chores/types';
import { termsOn, type Scheduled } from '../chores/versions';
import { isActionableTask, isTaskDone, isTaskInActiveQueue, splitTaskDayBlocks } from './progress';
import type { Task } from './types';

// Which of a series' tasks show on a day. A series is a rolling queue: its tasks move on as they are done, not
// with the calendar. Today shows the next sitting's tasks; each later day the chore is due shows the sitting after,
// as though everything before it gets done; an earlier day shows what was done on it.

/** A moment as the day it falls on by this device's clock, at UTC midnight. */
function localDay(value: string): Date {
    const date = new Date(value);
    return new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
}

function doneOn(task: Task, day: string, date: Date): boolean {
    if (!isTaskDone(task)) return false;
    if (task.completedOn) return task.completedOn === day;
    if (task.completedAt) return localDay(task.completedAt).getTime() === date.getTime();
    return false;
}

/** Where a series' queue stands. */
export interface SeriesQueue {
    /** The family's today, which the queue rolls from. It is not always the device's: a family's day can end after midnight. */
    today: Day;
    seriesStartDate?: string | null;
    /** How many sittings the family has brought forward: the queue starts that many on. */
    pullForwardCount?: number;
}

/** The tasks of a series that show on `viewDate`: an empty list when the series has nothing for that day. */
export function tasksForDate(tasks: readonly Task[], schedule: Scheduled, viewDate: Date, { today: todayKey, seriesStartDate, pullForwardCount = 0 }: SeriesQueue): Task[] {
    const view = toUtcDay(viewDate);
    const viewDay = view.toISOString().slice(0, 10);
    const today = toUtcDay(todayKey);
    const sorted = [...tasks].sort((left, right) => left.sortOrder - right.sortOrder);
    const blocks = splitTaskDayBlocks(sorted);
    const doable = new Set(blocks.flat().map((task) => task.id));

    // The queue rolls from today, or from the day the series starts if that is later.
    let anchor = today;
    if (seriesStartDate) {
        const start = toUtcDay(seriesStartDate);
        if (start.getTime() > today.getTime()) anchor = start;
    }
    const anchorDay = anchor.toISOString().slice(0, 10);

    if (view.getTime() < anchor.getTime()) return sorted.filter((task) => doable.has(task.id) && doneOn(task, viewDay, view));

    const queue = blocks
        .map((block) => block.filter((task) => isTaskInActiveQueue(task, viewDay) || doneOn(task, anchorDay, anchor) || doneOn(task, viewDay, view)))
        .filter((block) => block.length > 0);
    if (queue.length === 0) return [];

    if (view.getTime() === anchor.getTime()) return queue[pullForwardCount] ?? [];

    // A later day: the sitting as far along the queue as that day is along the chore's days from the anchor.
    if (!termsOn(schedule, viewDay).rrule) return [];
    const index = occurrencesBetween(schedule, anchor, view).findIndex((day) => toUtcDay(day).getTime() === view.getTime());
    if (index === -1) return [];
    return queue[pullForwardCount + index] ?? [];
}

/**
 * Whether a series shows on a day: its chore is due then, or it has been pulled forward to today, and it has tasks
 * showing, or, on a day the chore is really due, tasks stuck, passed over or waiting for a parent.
 */
export function isSeriesActiveForDate(tasks: readonly Task[], schedule: Scheduled, viewDate: Date, queue: SeriesQueue): boolean {
    if (tasks.length === 0) return false;
    const view = toUtcDay(viewDate);
    const scheduled = occurrencesBetween(schedule, view, view).length > 0;
    const pulledForwardToday = !scheduled && (queue.pullForwardCount ?? 0) > 0 && view.getTime() === toUtcDay(queue.today).getTime();
    if (!scheduled && !pulledForwardToday) return false;
    if (tasksForDate(tasks, schedule, viewDate, queue).length > 0) return true;
    // On a day pulled forward, a sitting already finished hides the series.
    if (!scheduled) return false;
    return tasks.some((task) => isActionableTask(task, tasks) && (task.workflowState === 'blocked' || task.workflowState === 'skipped' || task.workflowState === 'needs_review'));
}
