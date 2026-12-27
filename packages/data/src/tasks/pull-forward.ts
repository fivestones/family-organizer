import { addDays, dayName, weekdayName } from '../chores/family-day';
import { toUtcDay } from '../chores/occurrences';
import type { Day } from '../chores/types';
import type { Scheduled } from '../chores/versions';
import { areTodayTasksFinished, nextSitting, type NextSitting } from './schedule';
import { givenToday, hasStarted, seriesQueue, tasksForDate } from './scheduler';
import type { Task, TaskSeries } from './types';

// Doing a series' next tasks early: when it can be done, by whom, and how the screens that offer it say so.

export interface PullForward {
    /**
     * - `ready`: nothing is left of today's own tasks, or it has none, so the next ones can be done today.
     * - `pulled`: they were brought forward and nobody has begun them, so they can go back.
     * - `later`: today's own tasks come first.
     */
    kind: 'ready' | 'pulled' | 'later';
    next: NextSitting;
    title: string;
    detail: string;
    /** What the button says that does it. There is none for `later`. */
    action: string | null;
}

/** "tomorrow’s tasks", "Thursday’s tasks" within the week, or "the tasks for Mon, Mar 22". */
function tasksFor(day: Day, today: Day, locale?: string): string {
    if (day === addDays(today, 1)) return 'tomorrow’s tasks';
    return day < addDays(today, 7) ? `${weekdayName(day, 'full', locale)}’s tasks` : `the tasks for ${dayName(day, 'short', { today, locale })}`;
}
const asSentence = (words: string) => words[0]!.toUpperCase() + words.slice(1);

/** Whether a series' next tasks can be done today. `null` where a parent has not allowed it, or there are none to come. */
export function pullForwardOf(series: TaskSeries, chore: Scheduled, tasks: readonly Task[], today: Day, locale?: string): PullForward | null {
    if (!series.workAheadAllowed) return null;
    const queue = seriesQueue(series, today);
    const { pulledForward = 0 } = queue;
    if (pulledForward > 0 && givenToday(tasks, chore, queue).at(-1)?.every((task) => task.workflowState === 'not_started')) {
        const pulled = nextSitting({ chore, ...queue, pulledForward: pulledForward - 1 }, tasks);
        if (pulled?.place === pulledForward) {
            return { kind: 'pulled', next: pulled, title: `${asSentence(tasksFor(pulled.day, today, locale))} are part of today now.`, detail: 'The ones after them have moved up.', action: 'Put them back' };
        }
    }
    const next = nextSitting({ chore, ...queue }, tasks);
    if (!next || !hasStarted(queue)) return null;
    const theirs = tasksFor(next.day, today, locale);
    const showing = tasksForDate(tasks, chore, toUtcDay(today), queue);
    if (showing.length > 0 && !areTodayTasksFinished(showing)) {
        return { kind: 'later', next, title: '', detail: `Once today’s tasks are done, ${theirs} can be done today too.`, action: null };
    }
    return { kind: 'ready', next, title: showing.length > 0 ? 'That’s everything for today.' : 'No tasks today.', detail: `Want to get ahead? ${asSentence(theirs)} can be done now, and the ones after them move up.`, action: `Do ${theirs} today` };
}

/**
 * Whether someone may bring a series' tasks forward, or put them back: a parent for anyone, and a child for themselves.
 * With nobody logged in or picked, it is asked who they are first. The write rules say the same.
 */
export const mayPullForward = (person: { id: string; role: string | null } | null, series: Pick<TaskSeries, 'familyMemberId'>): boolean =>
    !person || person.role === 'parent' || !series.familyMemberId || series.familyMemberId === person.id;
