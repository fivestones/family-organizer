import { beforeEach, describe, expect, it } from 'vitest';
import { isSeriesActiveForDate, splitTaskDayBlocks, tasksForDate, type Task } from '@family-organizer/data';
import { freezeTime } from '@/test/utils/fake-clock';
import { aTask, dayBreak, doneTask } from '@/test/utils/tasks';
import { aChore } from '../../utils/chores';

// The same cases the old suite holds for the rolling queue, over the data layer's own tasks.

const daily = aChore({ rrule: 'FREQ=DAILY', startDate: '2026-03-01' });
const weekly = (byDay: string, exdates: string[] = []) => aChore({ rrule: `FREQ=WEEKLY;BYDAY=${byDay}`, startDate: '2026-03-02', exdates });
const on = (day: number) => new Date(2026, 2, day, 12, 0, 0);
const ids = (tasks: Task[]) => tasks.map((task) => task.id);
const threeBlocks = () => [aTask({ id: 'a', sortOrder: 1 }), dayBreak('br1', 2), aTask({ id: 'b', sortOrder: 3 }), dayBreak('br2', 4), aTask({ id: 'c', sortOrder: 5 })];

describe('which tasks show on a day', () => {
    beforeEach(() => freezeTime(new Date(2026, 2, 10, 12, 0, 0)));

    it('shows only what was done on a day before the queue’s start', () => {
        const tasks = [doneTask('t1', 1, '2026-03-08'), doneTask('t2', 2, '2026-03-10'), aTask({ id: 't3', sortOrder: 3 })];
        expect(ids(tasksForDate(tasks, daily, on(8)))).toEqual(['t1']);
    });

    it('shows the next sitting each later day the chore is due', () => {
        const tasks = threeBlocks();
        expect(ids(tasksForDate(tasks, daily, on(10)))).toEqual(['a']);
        expect(ids(tasksForDate(tasks, daily, on(11)))).toEqual(['b']);
        expect(ids(tasksForDate(tasks, daily, on(12)))).toEqual(['c']);
    });

    it('counts a series as showing only on the chore’s days within its tasks', () => {
        freezeTime(new Date(2026, 2, 2, 12, 0, 0));
        const tasks = [aTask({ id: 'a', sortOrder: 1 }), dayBreak('br1', 2), aTask({ id: 'b', sortOrder: 3 })];
        expect(isSeriesActiveForDate(tasks, weekly('MO,WE'), on(3))).toBe(false);
        expect(isSeriesActiveForDate(tasks, weekly('MO,WE'), on(4))).toBe(true);
        expect(isSeriesActiveForDate(tasks, weekly('MO,WE'), on(9))).toBe(false);
    });

    it('shows nothing on a later day the chore is not due', () => {
        expect(tasksForDate([aTask({ id: 'a', sortOrder: 1 })], weekly('MO'), on(11))).toEqual([]);
    });

    it('skips a skipped day without using up a sitting', () => {
        const tasks = [aTask({ id: 'a', sortOrder: 1 }), dayBreak('break', 2), aTask({ id: 'b', sortOrder: 3 })];
        const skipping = { ...daily, exdates: ['2026-03-11'] };
        expect(tasksForDate(tasks, skipping, on(11))).toEqual([]);
        expect(ids(tasksForDate(tasks, skipping, on(12)))).toEqual(['b']);
    });

    it('shows the first sitting today even when today is not a chore day, and goes on from the next one', () => {
        const tasks = [aTask({ id: 'a', sortOrder: 1 }), dayBreak('break', 2), aTask({ id: 'b', sortOrder: 3 })];
        expect(ids(tasksForDate(tasks, weekly('MO,TH'), on(10)))).toEqual(['a']);
        expect(ids(tasksForDate(tasks, weekly('MO,TH'), on(12)))).toEqual(['a']);
        expect(ids(tasksForDate(tasks, weekly('MO,TH'), on(16)))).toEqual(['b']);
    });

    it('makes no empty sitting from a break after finished tasks, or from one at the end', () => {
        expect(ids(tasksForDate([doneTask('done', 1, '2026-03-09'), dayBreak('break', 2), aTask({ id: 'next', sortOrder: 3 })], daily, on(10)))).toEqual(['next']);
        const tail = [aTask({ id: 'only', sortOrder: 1 }), dayBreak('tail-break', 2)];
        expect(ids(tasksForDate(tail, daily, on(10)))).toEqual(['only']);
        expect(tasksForDate(tail, daily, on(11))).toEqual([]);
    });

    it('drops finished sittings rather than showing an empty day for them', () => {
        const tasks = [aTask({ id: 'active', sortOrder: 1 }), dayBreak('break', 2), doneTask('finished', 3, '2026-03-09')];
        expect(ids(tasksForDate(tasks, daily, new Date(2026, 2, 10, 12)))).toEqual(['active']);
        expect(tasksForDate(tasks, daily, new Date(2026, 2, 11, 12))).toEqual([]);
        expect(splitTaskDayBlocks(tasks)).toHaveLength(2);
    });

    it('keeps a task showing on the day it was done for, after the queue’s start', () => {
        const tasks = [doneTask('completed-on-thu', 1, '2026-03-12'), dayBreak('break', 2), aTask({ id: 'next', sortOrder: 3 })];
        expect(ids(tasksForDate(tasks, weekly('MO,TH'), on(12)))).toEqual(['completed-on-thu']);
    });

    it('moves the queue on by the days pulled forward, today and after', () => {
        const tasks = threeBlocks();
        expect(ids(tasksForDate(tasks, daily, on(10), null, 0))).toEqual(['a']);
        expect(ids(tasksForDate(tasks, daily, on(10), null, 1))).toEqual(['b']);
        expect(ids(tasksForDate(tasks, daily, on(10), null, 2))).toEqual(['c']);
        expect(ids(tasksForDate(tasks, daily, on(11), null, 1))).toEqual(['c']);
        expect(tasksForDate([aTask({ id: 'a', sortOrder: 1 }), dayBreak('br1', 2), aTask({ id: 'b', sortOrder: 3 })], daily, on(10), null, 5)).toEqual([]);
    });

    it('shows a sitting pulled forward to today when today is not a chore day', () => {
        const tasks = [aTask({ id: 'a', sortOrder: 1 }), dayBreak('break', 2), aTask({ id: 'b', sortOrder: 3 })];
        expect(ids(tasksForDate(tasks, weekly('MO,WE'), on(10), null, 1))).toEqual(['b']);
        expect(isSeriesActiveForDate(tasks, weekly('MO,WE'), on(10), null, 1)).toBe(true);
    });

    it('starts the queue on the series’ own start day when that is later than today', () => {
        const tasks = threeBlocks();
        expect(tasksForDate(tasks, daily, on(11), '2026-03-12')).toEqual([]);
        expect(ids(tasksForDate(tasks, daily, on(12), '2026-03-12'))).toEqual(['a']);
        expect(ids(tasksForDate(tasks, daily, on(13), '2026-03-12'))).toEqual(['b']);
    });

    it('keeps a task put off until a later day out of the queue until then', () => {
        const tasks = [aTask({ id: 'later', sortOrder: 1, deferredUntil: '2026-03-12' }), aTask({ id: 'now', sortOrder: 2 })];
        expect(ids(tasksForDate(tasks, daily, on(10)))).toEqual(['now']);
    });
});
