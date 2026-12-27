import { getLocalDateKey } from '@family-organizer/shared-core';
import { addDays } from '../chores/family-day';
import { dayKey, occurrencesBetween, toUtcDay } from '../chores/occurrences';
import type { Day } from '../chores/types';
import { choreStart, repeats, type Scheduled } from '../chores/versions';
import { isTaskActiveState, isTaskDone, splitTaskDayBlocks } from './progress';
import { countGiven, givenToday, hasSittingToday, isWaiting, seriesQueue, sittingsAhead, sittingsToday, type SeriesQueue } from './scheduler';
import type { Task, TaskSeries } from './types';

// A series against its chore's calendar: the days its sittings were planned for, the days they now fall on, how far
// ahead or behind that leaves it, and the next one that may be brought forward.

/** The chore's days, and where the series' queue stands on the family's today. */
export interface SeriesSchedule extends SeriesQueue {
    chore: Scheduled;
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

/** How far ahead a series' days are looked for. */
function horizon(from: Day): Day {
    const far = toUtcDay(from);
    far.setUTCFullYear(far.getUTCFullYear() + 5);
    return dayKey(far);
}

const choreDays = (chore: Scheduled, from: Day): Day[] => occurrencesBetween(chore, toUtcDay(from), toUtcDay(horizon(from))).map(dayKey);

const laterOf = (one: Day, other: Day | null | undefined) => (other && other > one ? other : one);

/** The day the last sitting falls on with none yet done, counting from today, or from the day the series starts when that is later. */
export function plannedEndDate({ chore, seriesStartDate, today }: SeriesSchedule, totalTaskDays: number): Day | null {
    if (totalTaskDays <= 0 || !repeats(chore)) return null;
    return choreDays(chore, laterOf(today, seriesStartDate))[totalTaskDays - 1] ?? null;
}

/**
 * The day the last sitting now falls on, with what is left laid over the chore's days. A sitting that is stuck or was
 * passed over has still to be done, so it takes a day after the others. `null` when all are done, or there are no more days.
 */
export function projectedEndDate(schedule: SeriesSchedule, tasks: readonly Task[]): Day | null {
    const { chore, today } = schedule;
    const sittings = splitTaskDayBlocks(tasks);
    if (!repeats(chore) || sittings.every((sitting) => sitting.every(isTaskDone))) return null;

    const given = givenToday(tasks, chore, schedule);
    const ahead = sittingsAhead(tasks, chore, schedule, horizon(laterOf(today, schedule.seriesStartDate)));
    const placed = new Set([...given.flat(), ...ahead.flatMap((sitting) => sitting.tasks)]);
    if (sittings.flat().some((task) => isTaskActiveState(task.workflowState) && !placed.has(task))) return null;

    const last = ahead[ahead.length - 1]?.day ?? today;
    const isStuck = (task: Task) => task.workflowState === 'blocked' || task.workflowState === 'skipped';
    const stuck = sittings.filter((sitting) => sitting.some(isStuck) && !sitting.some((task) => placed.has(task))).length;
    if (stuck === 0) return last;
    const from = ahead.length > 0 || given.length > 0 ? addDays(last, 1) : today;
    return choreDays(chore, laterOf(from, schedule.seriesStartDate))[stuck - 1] ?? null;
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
    const days = occurrencesBetween(schedule.chore, toUtcDay(addDays(earlier, 1)), toUtcDay(later)).length;
    const unit = days === 1 ? '1 day' : `${days} days`;
    return live < planned ? { status: 'ahead', days, label: `${unit} ahead` } : { status: 'behind', days, label: `${unit} behind` };
}

export interface NextSitting {
    /** The day it is due. */
    day: Day;
    /** How many sittings are brought forward to today once this one is, too. */
    place: number;
}

/** The next sitting to do after today's, and after any already brought forward. */
export function nextSitting(schedule: SeriesSchedule, tasks: readonly Task[]): NextSitting | null {
    const { chore, today } = schedule;
    if (!repeats(chore)) return null;
    const given = countGiven(chore, schedule);
    const sittings = sittingsToday(tasks, today);
    const next = sittings.findIndex((sitting, index) => index >= given && isWaiting(sitting, today));
    if (next === -1) return null;
    const due = sittingsAhead(tasks, chore, schedule, horizon(laterOf(today, schedule.seriesStartDate))).find((sitting) => sitting.tasks.some((task) => sittings[next]!.includes(task)));
    return due ? { day: due.day, place: next + 1 - Number(hasSittingToday(chore, schedule)) } : null;
}

export interface SeriesStanding {
    plannedEnd: Day | null;
    projectedEnd: Day | null;
    drift: ScheduleDrift;
    next: NextSitting | null;
}

/** How a series stands on the family's today against the plan it was given, or, with none stored, against its own start day. */
export function seriesStanding(series: TaskSeries, chore: Scheduled, tasks: readonly Task[], today: Day): SeriesStanding {
    const schedule: SeriesSchedule = { chore, ...seriesQueue(series, today) };
    const plannedEnd = series.plannedEndDate ?? (series.startDate ? plannedEndDate({ chore, today: series.startDate }, countTaskDayBlocks(tasks)) : null);
    const projectedEnd = projectedEndDate(schedule, tasks);
    return { plannedEnd, projectedEnd, drift: scheduleDrift(plannedEnd, projectedEnd, schedule), next: nextSitting(schedule, tasks) };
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
 * The editor's dates for each task: planned, as the chore's days fall from the series' start, and projected, as the queue
 * lays what is left over them from today.
 */
export function taskSchedulePreview(schedule: SeriesSchedule, tasks: readonly Task[]): Record<string, TaskSchedulePreview> {
    const { chore, seriesStartDate, today } = schedule;
    if (!repeats(chore)) return {};
    const result: Record<string, TaskSchedulePreview> = {};
    for (const task of tasks) {
        const completedDateKey = isTaskDone(task) ? task.completedOn || (task.completedAt ? getLocalDateKey(new Date(task.completedAt)) : null) : null;
        result[task.id] = { plannedDateKey: null, projectedDateKey: null, completedDateKey };
    }

    const planned = choreDays(chore, seriesStartDate || choreStart(chore));
    splitTaskDayBlocks(tasks).forEach((sitting, index) => {
        for (const task of sitting) result[task.id]!.plannedDateKey = planned[index] ?? null;
    });
    for (const task of givenToday(tasks, chore, schedule).flat()) result[task.id]!.projectedDateKey = today;
    for (const { day, tasks: showing } of sittingsAhead(tasks, chore, schedule, horizon(laterOf(today, seriesStartDate)))) {
        for (const task of showing) result[task.id]!.projectedDateKey ??= day;
    }
    return result;
}
