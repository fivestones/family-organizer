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
/** With the family's today the tenth, unless it says another. */
const queue = (seriesStartDate: string | null = null, pullForwardCount = 0, today = '2026-03-10') => ({ today, seriesStartDate, pullForwardCount });
const showing = (tasks: Task[], chore: typeof daily, day: Date, ...at: Parameters<typeof queue>) => tasksForDate(tasks, chore, day, queue(...at));
const isActive = (tasks: Task[], chore: typeof daily, day: Date, ...at: Parameters<typeof queue>) => isSeriesActiveForDate(tasks, chore, day, queue(...at));
const threeBlocks = () => [aTask({ id: 'a', sortOrder: 1 }), dayBreak('br1', 2), aTask({ id: 'b', sortOrder: 3 }), dayBreak('br2', 4), aTask({ id: 'c', sortOrder: 5 })];

describe('which tasks show on a day', () => {
    // Past midnight on the device, and still the tenth for the family, whose day has not ended.
    beforeEach(() => freezeTime(new Date(2026, 2, 11, 0, 30, 0)));

    it('shows only what was done on a day before the queue’s start', () => {
        const tasks = [doneTask('t1', 1, '2026-03-08'), doneTask('t2', 2, '2026-03-10'), aTask({ id: 't3', sortOrder: 3 })];
        expect(ids(showing(tasks, daily, on(8)))).toEqual(['t1']);
    });

    it('shows the next sitting each later day the chore is due', () => {
        const tasks = threeBlocks();
        expect(ids(showing(tasks, daily, on(10)))).toEqual(['a']);
        expect(ids(showing(tasks, daily, on(11)))).toEqual(['b']);
        expect(ids(showing(tasks, daily, on(12)))).toEqual(['c']);
    });

    it('counts a series as showing only on the chore’s days within its tasks', () => {
        const tasks = [aTask({ id: 'a', sortOrder: 1 }), dayBreak('br1', 2), aTask({ id: 'b', sortOrder: 3 })];
        expect(isActive(tasks, weekly('MO,WE'), on(3), null, 0, '2026-03-02')).toBe(false);
        expect(isActive(tasks, weekly('MO,WE'), on(4), null, 0, '2026-03-02')).toBe(true);
        expect(isActive(tasks, weekly('MO,WE'), on(9), null, 0, '2026-03-02')).toBe(false);
    });

    it('shows nothing on a later day the chore is not due', () => {
        expect(showing([aTask({ id: 'a', sortOrder: 1 })], weekly('MO'), on(11))).toEqual([]);
    });

    it('skips a skipped day without using up a sitting', () => {
        const tasks = [aTask({ id: 'a', sortOrder: 1 }), dayBreak('break', 2), aTask({ id: 'b', sortOrder: 3 })];
        const skipping = { ...daily, exdates: ['2026-03-11'] };
        expect(showing(tasks, skipping, on(11))).toEqual([]);
        expect(ids(showing(tasks, skipping, on(12)))).toEqual(['b']);
    });

    it('shows the first sitting today even when today is not a chore day, and goes on from the next one', () => {
        const tasks = [aTask({ id: 'a', sortOrder: 1 }), dayBreak('break', 2), aTask({ id: 'b', sortOrder: 3 })];
        expect(ids(showing(tasks, weekly('MO,TH'), on(10)))).toEqual(['a']);
        expect(ids(showing(tasks, weekly('MO,TH'), on(12)))).toEqual(['a']);
        expect(ids(showing(tasks, weekly('MO,TH'), on(16)))).toEqual(['b']);
    });

    it('makes no empty sitting from a break after finished tasks, or from one at the end', () => {
        expect(ids(showing([doneTask('done', 1, '2026-03-09'), dayBreak('break', 2), aTask({ id: 'next', sortOrder: 3 })], daily, on(10)))).toEqual(['next']);
        const tail = [aTask({ id: 'only', sortOrder: 1 }), dayBreak('tail-break', 2)];
        expect(ids(showing(tail, daily, on(10)))).toEqual(['only']);
        expect(showing(tail, daily, on(11))).toEqual([]);
    });

    it('drops finished sittings rather than showing an empty day for them', () => {
        const tasks = [aTask({ id: 'active', sortOrder: 1 }), dayBreak('break', 2), doneTask('finished', 3, '2026-03-09')];
        expect(ids(showing(tasks, daily, new Date(2026, 2, 10, 12)))).toEqual(['active']);
        expect(showing(tasks, daily, new Date(2026, 2, 11, 12))).toEqual([]);
        expect(splitTaskDayBlocks(tasks)).toHaveLength(2);
    });

    it('keeps a task showing on the day it was done for, after the queue’s start', () => {
        const tasks = [doneTask('completed-on-thu', 1, '2026-03-12'), dayBreak('break', 2), aTask({ id: 'next', sortOrder: 3 })];
        expect(ids(showing(tasks, weekly('MO,TH'), on(12)))).toEqual(['completed-on-thu']);
    });

    it('moves the queue on by the days pulled forward, today and after', () => {
        const tasks = threeBlocks();
        expect(ids(showing(tasks, daily, on(10), null, 0))).toEqual(['a']);
        expect(ids(showing(tasks, daily, on(10), null, 1))).toEqual(['b']);
        expect(ids(showing(tasks, daily, on(10), null, 2))).toEqual(['c']);
        expect(ids(showing(tasks, daily, on(11), null, 1))).toEqual(['c']);
        expect(showing([aTask({ id: 'a', sortOrder: 1 }), dayBreak('br1', 2), aTask({ id: 'b', sortOrder: 3 })], daily, on(10), null, 5)).toEqual([]);
    });

    it('shows a sitting pulled forward to today when today is not a chore day', () => {
        const tasks = [aTask({ id: 'a', sortOrder: 1 }), dayBreak('break', 2), aTask({ id: 'b', sortOrder: 3 })];
        expect(ids(showing(tasks, weekly('MO,WE'), on(10), null, 1))).toEqual(['b']);
        expect(isActive(tasks, weekly('MO,WE'), on(10), null, 1)).toBe(true);
    });

    it('starts the queue on the series’ own start day when that is later than today', () => {
        const tasks = threeBlocks();
        expect(showing(tasks, daily, on(11), '2026-03-12')).toEqual([]);
        expect(ids(showing(tasks, daily, on(12), '2026-03-12'))).toEqual(['a']);
        expect(ids(showing(tasks, daily, on(13), '2026-03-12'))).toEqual(['b']);
    });

    it('keeps a task put off until a later day out of the queue until then', () => {
        const tasks = [aTask({ id: 'later', sortOrder: 1, deferredUntil: '2026-03-12' }), aTask({ id: 'now', sortOrder: 2 })];
        expect(ids(showing(tasks, daily, on(10)))).toEqual(['now']);
    });
});
