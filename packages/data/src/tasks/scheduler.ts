import { addDays } from '../chores/family-day';
import { dayKey, occurrencesBetween, toUtcDay } from '../chores/occurrences';
import type { Day } from '../chores/types';
import { termsOn, type Scheduled } from '../chores/versions';
import { isActionableTask, isTaskActiveState, isTaskDone, isTaskInActiveQueue, splitTaskDayBlocks } from './progress';
import type { Task, TaskSeries } from './types';

// Which of a series' tasks show on a day. A series is a rolling queue: its tasks move on as they are done, not
// with the calendar. Today, when the chore is due, shows the next sitting's tasks; each later day the chore is due shows the sitting after,
// as though everything before it gets done; an earlier day shows what was done on it.

/** A moment as the day it falls on by this device's clock, at UTC midnight. */
function localDay(value: string): Date {
    const date = new Date(value);
    return new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
}

function doneOn(task: Task, day: Day): boolean {
    if (!isTaskDone(task)) return false;
    if (task.completedOn) return task.completedOn === day;
    if (task.completedAt) return dayKey(localDay(task.completedAt)) === day;
    return false;
}

/** Where a series' queue stands on the family's today, which is not always the device's: a family's day can end after midnight. */
export interface SeriesQueue {
    today: Day;
    seriesStartDate?: Day | null;
    /** How many sittings have been brought forward to today: on from today's own, or from the first of all on a day it has none. */
    pulledForward?: number;
}

/**
 * A series' queue on a day. A sitting is brought forward for the day it is done on, and counts on no other: by the next,
 * the queue has moved on by itself.
 */
export function seriesQueue(series: Pick<TaskSeries, 'startDate' | 'pullForwardCount' | 'pulledForwardOn'>, today: Day): SeriesQueue {
    return { today, seriesStartDate: series.startDate, pulledForward: series.pulledForwardOn === today ? series.pullForwardCount : 0 };
}

/** Whether a sitting of a series has been brought forward to the family's today. */
export const isPulledForward = (series: Parameters<typeof seriesQueue>[0], today: Day) => (seriesQueue(series, today).pulledForward ?? 0) > 0;

export const isWaiting = (sitting: readonly Task[], day: Day) => sitting.some((task) => isTaskInActiveQueue(task, day));

const isDue = (schedule: Scheduled, day: Day) => occurrencesBetween(schedule, toUtcDay(day), toUtcDay(day)).length > 0;

/** Whether the queue has reached the day the series starts. Bringing a sitting forward starts it early. */
export const hasStarted = ({ today, seriesStartDate, pulledForward = 0 }: SeriesQueue) => pulledForward > 0 || !seriesStartDate || seriesStartDate <= today;

/** The sittings waiting today and those finished today, in order. The first is today's own. */
export function sittingsToday(tasks: readonly Task[], today: Day): Task[][] {
    return splitTaskDayBlocks(tasks)
        .map((sitting) => sitting.filter((task) => isTaskInActiveQueue(task, today) || doneOn(task, today)))
        .filter((sitting) => sitting.length > 0);
}

/** Whether today has a sitting of its own: the chore is due, and the series has begun. */
export const hasSittingToday = (schedule: Scheduled, { today, seriesStartDate }: SeriesQueue) => (!seriesStartDate || seriesStartDate <= today) && isDue(schedule, today);

/** How many of the sittings today holds are for today: its own, and those brought forward. */
export const countGiven = (schedule: Scheduled, queue: SeriesQueue) => (queue.pulledForward ?? 0) + Number(hasSittingToday(schedule, queue));

/** The sittings that are for today. On a day the chore is not due the first can be done early, and is still due on its next day. */
export const givenToday = (tasks: readonly Task[], schedule: Scheduled, queue: SeriesQueue): Task[][] => sittingsToday(tasks, queue.today).slice(0, countGiven(schedule, queue));

/** Of today's sittings the first not finished, or the last when all are. */
function showingToday(given: readonly Task[][], today: Day): Task[] {
    return given.find((sitting) => isWaiting(sitting, today)) ?? given[given.length - 1] ?? [];
}

export interface Sitting {
    day: Day;
    tasks: Task[];
}

/**
 * The sittings after today's, laid over the chore's days up to `until` as though everything before each gets done. One
 * put off until later is taken up when its day comes, and one already done for a later day stays on it.
 */
export function sittingsAhead(tasks: readonly Task[], schedule: Scheduled, queue: SeriesQueue, until: Day): Sitting[] {
    const { today, seriesStartDate } = queue;
    const tomorrow = addDays(today, 1);
    const from = seriesStartDate && seriesStartDate > tomorrow ? seriesStartDate : tomorrow;
    if (until < from) return [];

    const given = new Set(givenToday(tasks, schedule, queue).flat());
    const blocks = splitTaskDayBlocks(tasks);
    const ahead: Sitting[] = [];
    for (const date of occurrencesBetween(schedule, toUtcDay(from), toUtcDay(until))) {
        const day = dayKey(date);
        if (!termsOn(schedule, day).rrule) continue;
        const next = blocks.map((block) => block.filter((task) => doneOn(task, day) || (isTaskInActiveQueue(task, day) && !given.has(task)))).find((block) => block.length > 0);
        if (next) {
            ahead.push({ day, tasks: next });
            for (const task of next) given.add(task);
            continue;
        }
        const isMoreToCome = blocks.flat().some((task) => !given.has(task) && (isTaskActiveState(task.workflowState) || (task.completedOn ?? '') > day));
        if (!isMoreToCome) break;
    }
    return ahead;
}

/** The tasks of a series that show on `viewDate`: an empty list when the series has nothing for that day. */
export function tasksForDate(tasks: readonly Task[], schedule: Scheduled, viewDate: Date, queue: SeriesQueue): Task[] {
    const day = dayKey(viewDate);
    const given = day === queue.today ? givenToday(tasks, schedule, queue) : [];
    if (given.length > 0) return showingToday(given, day);
    // Before the queue, and today when it has no tasks of its own: what was done on the day.
    if (day <= queue.today || (queue.seriesStartDate && day < queue.seriesStartDate)) return splitTaskDayBlocks(tasks).flat().filter((task) => doneOn(task, day));
    const last = sittingsAhead(tasks, schedule, queue, day).pop();
    return last?.day === day ? last.tasks : [];
}

/**
 * Whether a series shows on a day: its chore is due then, or it has been pulled forward to today, and it has tasks
 * showing, or, on a day the chore is really due, tasks stuck, passed over or waiting for a parent.
 */
export function isSeriesActiveForDate(tasks: readonly Task[], schedule: Scheduled, viewDate: Date, queue: SeriesQueue): boolean {
    if (tasks.length === 0) return false;
    const day = dayKey(viewDate);
    const scheduled = isDue(schedule, day);
    if (!scheduled && !((queue.pulledForward ?? 0) > 0 && day === queue.today)) return false;
    if (tasksForDate(tasks, schedule, viewDate, queue).length > 0) return true;
    // On a day pulled forward, a sitting already finished hides the series.
    if (!scheduled) return false;
    return tasks.some((task) => isActionableTask(task, tasks) && (task.workflowState === 'blocked' || task.workflowState === 'skipped' || task.workflowState === 'needs_review'));
}
