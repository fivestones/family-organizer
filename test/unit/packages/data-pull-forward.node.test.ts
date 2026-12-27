import { describe, expect, it } from 'vitest';
import { buildTaskBinEntries, isSeriesActiveForDate, mayPullForward, pullForwardOf, seriesQueue, tasksForDate, toUtcDay, type Task, type TaskSeries } from '@family-organizer/data';
import { aSeries, aTask, dayBreak, doneTask } from '@/test/utils/tasks';
import { aChore } from '../../utils/chores';

// Doing a series' next tasks early: when it is offered, how it is said, and to whom.

const TODAY = '2026-03-10';
/** A chore of every day, or of Mondays and Thursdays. March 10 is a Tuesday. */
const [daily, twiceAWeek] = ['FREQ=DAILY', 'FREQ=WEEKLY;BYDAY=MO,TH'].map((rrule) => aChore({ startDate: '2026-01-01', rrule }));
const sittings = (...states: Array<Task['workflowState']>) =>
    states.flatMap((workflowState, index) => [
        ...(index > 0 ? [dayBreak(`break-${index}`, index * 2 - 1)] : []),
        workflowState === 'done' ? doneTask(`task-${index}`, index * 2, TODAY) : aTask({ id: `task-${index}`, sortOrder: index * 2, workflowState }),
    ]);
const offer = (tasks: Task[], series: Partial<TaskSeries> = {}, chore = daily!) => pullForwardOf(aSeries({ id: 'reading', workAheadAllowed: true, ...series }), chore, tasks, TODAY, 'en-US');
const pulled = (count: number, day = TODAY) => ({ pullForwardCount: count, pulledForwardOn: day });

describe('doing the next tasks early', () => {
    it('is offered once nothing is left of today’s, by the day they are for', () => {
        expect(offer(sittings('done', 'not_started'))).toEqual({
            kind: 'ready',
            next: { day: '2026-03-11', place: 1 },
            title: 'That’s everything for today.',
            detail: 'Want to get ahead? Tomorrow’s tasks can be done now, and the ones after them move up.',
            action: 'Do tomorrow’s tasks today',
        });
        expect(offer(sittings('done', 'not_started'), {}, twiceAWeek)).toMatchObject({ kind: 'ready', action: 'Do Thursday’s tasks today' });
        expect(offer(sittings('done', 'not_started'), {}, aChore({ startDate: '2026-01-01', rrule: 'FREQ=MONTHLY;BYMONTHDAY=20' }))).toMatchObject({
            action: 'Do the tasks for Fri, Mar 20 today',
            detail: 'Want to get ahead? The tasks for Fri, Mar 20 can be done now, and the ones after them move up.',
        });
        // One handed in for a parent to look at, or stuck, is out of the way too.
        for (const workflowState of ['needs_review', 'blocked', 'skipped'] as const) {
            const tasks = [doneTask('read', 0, TODAY), aTask({ id: 'report', sortOrder: 1, workflowState }), dayBreak('break', 2), aTask({ id: 'next', sortOrder: 3 })];
            expect(offer(tasks), workflowState).toMatchObject({ kind: 'ready', next: { day: '2026-03-11', place: 1 } });
        }
    });

    it('waits for today’s own tasks', () => {
        for (const state of ['not_started', 'in_progress'] as const) {
            expect(offer(sittings(state, 'not_started'))).toMatchObject({ kind: 'later', action: null, detail: 'Once today’s tasks are done, tomorrow’s tasks can be done today too.' });
        }
    });

    it('is offered on a day with none, and takes just the first', () => {
        expect(offer(sittings('not_started', 'not_started'), {}, twiceAWeek)).toMatchObject({ kind: 'ready', next: { day: '2026-03-12', place: 1 }, title: 'No tasks today.', action: 'Do Thursday’s tasks today' });
        expect(offer(sittings('not_started', 'not_started'), pulled(1), twiceAWeek)).toMatchObject({ kind: 'pulled', title: 'Thursday’s tasks are part of today now.' });
        expect(offer(sittings('in_progress', 'not_started'), pulled(1), twiceAWeek)).toMatchObject({ kind: 'later' });
        expect(offer(sittings('done', 'not_started'), pulled(1), twiceAWeek)).toMatchObject({ kind: 'ready', next: { day: '2026-03-12', place: 2 }, title: 'That’s everything for today.' });
    });

    it('is not offered where a parent has not allowed it, with nothing to come, or before a series starts', () => {
        expect(offer(sittings('done', 'not_started'), { workAheadAllowed: false })).toBeNull();
        expect(offer(sittings('done', 'done'))).toBeNull();
        expect(offer(sittings('not_started', 'not_started'), { startDate: '2026-03-20' })).toBeNull();
        expect(offer(sittings('done', 'not_started'), {}, aChore({ startDate: '2026-01-01', rrule: null }))).toBeNull();
    });

    it('can be taken back until someone begins them, and then goes on to the ones after', () => {
        expect(offer(sittings('done', 'not_started', 'not_started'), pulled(1))).toEqual({
            kind: 'pulled',
            next: { day: '2026-03-11', place: 1 },
            title: 'Tomorrow’s tasks are part of today now.',
            detail: 'The ones after them have moved up.',
            action: 'Put them back',
        });
        expect(offer(sittings('done', 'in_progress', 'not_started'), pulled(1))).toMatchObject({ kind: 'later' });
        expect(offer(sittings('done', 'done', 'not_started'), pulled(1))).toMatchObject({ kind: 'ready', next: { day: '2026-03-11', place: 2 } });
        expect(offer(sittings('done', 'done', 'not_started'), pulled(2))).toMatchObject({ kind: 'pulled', next: { place: 2 } });
        // What was brought forward on another day counts for nothing today.
        expect(offer(sittings('done', 'not_started'), pulled(1, '2026-03-09'))).toMatchObject({ kind: 'ready', next: { place: 1 } });
    });

    it('leaves tasks begun early and not finished on the day they were always for, and never late for it', () => {
        // On Tuesday, after Monday's were caught up on, Thursday's were brought forward and begun.
        const tasks = [doneTask('task-0', 0, TODAY), dayBreak('break', 1), aTask({ id: 'task-1', sortOrder: 2, workflowState: 'in_progress' }), dayBreak('break-2', 3), aTask({ id: 'task-2', sortOrder: 4 })];
        const series = aSeries({ id: 'reading', workAheadAllowed: true, startDate: '2026-03-09', ...pulled(2) });
        const showing = (day: string) => (isSeriesActiveForDate(tasks, twiceAWeek!, toUtcDay(day), seriesQueue(series, day)) ? tasksForDate(tasks, twiceAWeek!, toUtcDay(day), seriesQueue(series, day)).map((task) => task.id) : []);
        expect([TODAY, '2026-03-11', '2026-03-12'].map(showing)).toEqual([['task-1'], [], ['task-1']]);

        const late = (state: Task['workflowState'], day: string) =>
            buildTaskBinEntries([{ series: { ...series, chore: twiceAWeek! }, tasks: tasks.map((task) => (task.id === 'task-1' ? { ...task, workflowState: state, completedOn: state === 'done' ? day : null } : task)) }], {}, day).find(({ task }) => task.id === 'task-1')!.lateness;
        for (const day of [TODAY, '2026-03-11', '2026-03-12']) expect([late('in_progress', day), late('done', day)], day).toEqual([null, null]);
        // By Monday it is a day late, as it would be had nobody brought it forward.
        expect(late('in_progress', '2026-03-16')).toMatchObject({ kind: 'overdue', days: 1, scheduledDate: '2026-03-12' });
    });

    it('is for a parent, whoever’s they are, or for the child themselves', () => {
        const series = { familyMemberId: 'eli' };
        expect(mayPullForward({ id: 'dana', role: 'parent' }, series)).toBe(true);
        expect(mayPullForward({ id: 'eli', role: 'child' }, series)).toBe(true);
        expect(mayPullForward({ id: 'fay', role: 'child' }, series)).toBe(false);
        expect(mayPullForward({ id: 'fay', role: 'child' }, { familyMemberId: null })).toBe(true);
        // Nobody yet: they are asked who they are.
        expect(mayPullForward(null, series)).toBe(true);
    });
});
