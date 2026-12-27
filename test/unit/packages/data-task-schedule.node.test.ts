import { describe, expect, it } from 'vitest';
import {
    areTodayTasksFinished,
    countCompletedTaskDayBlocks,
    countTaskDayBlocks,
    deletionImpact,
    nextSitting,
    plannedEndDate,
    projectedEndDate,
    scheduleDrift,
    seriesStanding,
    taskDayBlocks,
    taskHasData,
    taskSchedulePreview,
} from '@family-organizer/data';
import { aSeries, aTask, anUpdate, dayBreak, doneTask } from '@/test/utils/tasks';
import { aChore } from '../../utils/chores';

// The same cases the old suite holds for a series against its chore's calendar, and for what deleting a task
// loses, over the data layer's own tasks.

const daily = (seriesStartDate: string | null = null, today = '2026-03-10') => ({ chore: aChore({ startDate: '2026-01-01', rrule: 'RRULE:FREQ=DAILY' }), seriesStartDate, today });

/** Four sittings of a task each, `a` to `d`, with the days some were done on. */
const fourSittings = (done: Record<string, string> = {}) =>
    ['a', 'b', 'c', 'd'].flatMap((id, index) => [
        ...(index > 0 ? [dayBreak(`before-${id}`, index * 2 - 1)] : []),
        done[id] ? doneTask(id, index * 2, done[id]) : aTask({ id, sortOrder: index * 2 }),
    ]);

describe('a series against its chore’s days', () => {
    it('separates the plan from where the rolling queue now puts each task', () => {
        const schedule = { chore: aChore({ startDate: '2026-04-01', rrule: 'RRULE:FREQ=DAILY' }), seriesStartDate: '2026-04-01', today: '2026-04-03' };
        const tasks = [doneTask('done', 0, '2026-04-01'), dayBreak('break-1', 1), aTask({ id: 'current', sortOrder: 2, workflowState: 'in_progress' }), dayBreak('break-2', 3), aTask({ id: 'next', sortOrder: 4 })];
        const preview = taskSchedulePreview(schedule, tasks);
        expect(preview.done).toEqual({ plannedDateKey: '2026-04-01', projectedDateKey: null, completedDateKey: '2026-04-01' });
        expect(preview.current).toEqual({ plannedDateKey: '2026-04-02', projectedDateKey: '2026-04-03', completedDateKey: null });
        expect(preview.next).toEqual({ plannedDateKey: '2026-04-03', projectedDateKey: '2026-04-04', completedDateKey: null });
    });

    it('puts a sitting pulled forward on today in the editor, and the rest a day sooner', () => {
        const preview = taskSchedulePreview({ ...daily('2026-03-10'), pulledForward: 1 }, fourSittings({ a: '2026-03-10' }));
        expect([preview.b, preview.c, preview.d].map((entry) => entry?.projectedDateKey)).toEqual(['2026-03-10', '2026-03-11', '2026-03-12']);
        expect(preview.d?.plannedDateKey).toBe('2026-03-13');
    });

    it('counts sittings, ignoring empty ones and headings', () => {
        expect(countTaskDayBlocks([aTask({ id: 'a', sortOrder: 0 }), aTask({ id: 'b', sortOrder: 1 })])).toBe(1);
        expect(countTaskDayBlocks([])).toBe(0);
        expect(countTaskDayBlocks([dayBreak('x', 0), dayBreak('y', 1)])).toBe(0);
        expect(countTaskDayBlocks([dayBreak('lead', 0), aTask({ id: 'a', sortOrder: 1 }), dayBreak('b1', 2), dayBreak('b2', 3), aTask({ id: 'b', sortOrder: 4 }), dayBreak('tail', 5)])).toBe(2);
        const withHeading = [aTask({ id: 'heading', sortOrder: 0 }), aTask({ id: 'child', sortOrder: 1, parentId: 'heading' }), dayBreak('b', 2), aTask({ id: 'later', sortOrder: 3 })];
        expect(taskDayBlocks(withHeading).map((block) => block.tasks.map((task) => task.id))).toEqual([['child'], ['later']]);

        const tasks = [doneTask('a', 0, '2026-01-01'), dayBreak('b', 1), aTask({ id: 'c', sortOrder: 2 }), doneTask('d', 3, '2026-01-02')];
        expect(countCompletedTaskDayBlocks(tasks)).toBe(1);
    });

    it('finds the next sitting to bring forward, down to the last', () => {
        const next = (done: Record<string, string>, more: { pulledForward?: number; today?: string } = {}) => nextSitting({ ...daily(null, more.today), pulledForward: more.pulledForward }, fourSittings(done));
        expect(next({})).toEqual({ day: '2026-03-11', place: 1 });
        // Done or not, today's own makes no difference to when the next is due.
        expect(next({ a: '2026-03-10' })).toEqual({ day: '2026-03-11', place: 1 });
        expect(next({ a: '2026-03-10' }, { pulledForward: 1 })).toEqual({ day: '2026-03-11', place: 2 });
        expect(next({ a: '2026-03-10', b: '2026-03-10' }, { pulledForward: 1 })).toEqual({ day: '2026-03-11', place: 2 });
        expect(next({ a: '2026-03-10', b: '2026-03-10', c: '2026-03-10' }, { pulledForward: 2 })).toEqual({ day: '2026-03-11', place: 3 });
        expect(next({ a: '2026-03-10', b: '2026-03-10', c: '2026-03-10' }, { pulledForward: 3 })).toBeNull();
        // One done out of turn is passed over.
        expect(next({ a: '2026-03-10', b: '2026-03-10' })).toEqual({ day: '2026-03-11', place: 2 });
        // The last sitting but one is today's, two days on.
        expect(next({ a: '2026-03-10', b: '2026-03-11', c: '2026-03-12' }, { today: '2026-03-12' })).toEqual({ day: '2026-03-13', place: 1 });
        expect(nextSitting({ chore: aChore({ startDate: '2026-03-10', rrule: null }), today: '2026-03-10' }, fourSittings())).toBeNull();
    });

    it('says when the next sitting is due on the chore’s own days, and before the series starts', () => {
        const mondaysAndThursdays = { chore: aChore({ startDate: '2026-03-02', rrule: 'FREQ=WEEKLY;BYDAY=MO,TH' }), today: '2026-03-10' };
        // The tenth is a Tuesday, with none of its own: bringing one forward is the first of all.
        expect(nextSitting(mondaysAndThursdays, fourSittings())).toEqual({ day: '2026-03-12', place: 1 });
        expect(nextSitting(mondaysAndThursdays, fourSittings({ a: '2026-03-10' }))).toEqual({ day: '2026-03-12', place: 2 });
        expect(nextSitting({ ...mondaysAndThursdays, pulledForward: 2 }, fourSittings({ a: '2026-03-10' }))).toEqual({ day: '2026-03-12', place: 3 });
        expect(nextSitting(daily('2026-03-20'), fourSittings())).toEqual({ day: '2026-03-20', place: 1 });
    });

    it('projects the end from what is left, and brings it closer as sittings are pulled forward and done', () => {
        const end = (done: Record<string, string>, more: { pulledForward?: number; today?: string } = {}) => projectedEndDate({ ...daily(null, more.today), pulledForward: more.pulledForward }, fourSittings(done));
        expect(end({})).toBe('2026-03-13');
        expect(end({ a: '2026-03-10' })).toBe('2026-03-13');
        // On time, the end stays where it was.
        expect(end({ a: '2026-03-10' }, { today: '2026-03-11' })).toBe('2026-03-13');
        expect(end({ a: '2026-03-10', b: '2026-03-11', c: '2026-03-12' }, { today: '2026-03-12' })).toBe('2026-03-13');
        expect(end({ a: '2026-03-10' }, { pulledForward: 1 })).toBe('2026-03-12');
        expect(end({ a: '2026-03-10', b: '2026-03-10' }, { today: '2026-03-11' })).toBe('2026-03-12');
        expect(end({ a: '2026-03-10', b: '2026-03-10', c: '2026-03-10' }, { pulledForward: 3 })).toBe('2026-03-10');
        // A day missed.
        expect(end({}, { today: '2026-03-11' })).toBe('2026-03-14');
        expect(end({ a: '2026-03-10', b: '2026-03-10', c: '2026-03-10', d: '2026-03-10' })).toBeNull();
        expect(projectedEndDate(daily(), [])).toBeNull();
    });

    it('counts a sitting that is stuck as still to be done, and one handed in as over', () => {
        const [a, ...rest] = fourSittings();
        expect(projectedEndDate(daily(), [{ ...a!, workflowState: 'blocked' }, ...rest])).toBe('2026-03-13');
        expect(projectedEndDate(daily(), [{ ...a!, workflowState: 'needs_review' }, ...rest])).toBe('2026-03-12');
        expect(projectedEndDate(daily(), [{ ...a!, workflowState: 'blocked' }])).toBe('2026-03-10');
        expect(projectedEndDate(daily(), [{ ...a!, workflowState: 'needs_review' }])).toBe('2026-03-10');
    });

    it('has no end when the chore stops before the sittings do', () => {
        const chore = aChore({ startDate: '2026-03-01', rrule: 'FREQ=DAILY;UNTIL=20260311T000000Z' });
        expect(projectedEndDate({ chore, today: '2026-03-10' }, fourSittings())).toBeNull();
        expect(projectedEndDate({ chore, today: '2026-03-10' }, fourSittings({ a: '2026-03-09', b: '2026-03-09' }))).toBe('2026-03-11');
    });

    it('is on target on every day it keeps to the plan, and ahead by the days pulled forward', () => {
        const { chore } = daily();
        const label = (series: Partial<ReturnType<typeof aSeries>>, done: Record<string, string>, today: string) => seriesStanding(aSeries({ id: 's', ...series }), chore, fourSittings(done), today).drift.label;
        const planned = { plannedEndDate: '2026-03-13' };
        expect(label(planned, {}, '2026-03-10')).toBe('On target');
        expect(label(planned, { a: '2026-03-10' }, '2026-03-11')).toBe('On target');
        expect(label(planned, { a: '2026-03-10', b: '2026-03-11', c: '2026-03-12' }, '2026-03-12')).toBe('On target');
        expect(label({ ...planned, pullForwardCount: 1, pulledForwardOn: '2026-03-10' }, { a: '2026-03-10', b: '2026-03-10' }, '2026-03-10')).toBe('1 day ahead');
        expect(label({ ...planned, pullForwardCount: 1, pulledForwardOn: '2026-03-10' }, { a: '2026-03-10', b: '2026-03-10' }, '2026-03-11')).toBe('1 day ahead');
        expect(label(planned, { a: '2026-03-10' }, '2026-03-12')).toBe('1 day behind');
        // With no plan stored, its start day is what it is held to; with neither, nothing is.
        expect(label({ startDate: '2026-03-10' }, { a: '2026-03-10' }, '2026-03-12')).toBe('1 day behind');
        expect(label({}, { a: '2026-03-10' }, '2026-03-12')).toBe('On target');
    });

    it('counts today as finished when nothing showing is still waiting', () => {
        expect(areTodayTasksFinished([])).toBe(false);
        expect(areTodayTasksFinished([aTask({ id: 'a', sortOrder: 0, workflowState: 'blocked' }), aTask({ id: 'b', sortOrder: 1 })])).toBe(false);
        expect(areTodayTasksFinished([aTask({ id: 'a', sortOrder: 0, workflowState: 'in_progress' })])).toBe(false);
        expect(areTodayTasksFinished([aTask({ id: 'a', sortOrder: 0, workflowState: 'blocked' }), doneTask('b', 1, '2026-01-01'), aTask({ id: 'c', sortOrder: 2, workflowState: 'needs_review' })])).toBe(true);
    });

    it('measures drift in the chore’s days', () => {
        expect(scheduleDrift('2026-01-10', '2026-01-10', daily())).toMatchObject({ status: 'on_target', days: 0 });
        expect(scheduleDrift(null, '2026-01-10', daily())).toMatchObject({ status: 'on_target' });
        expect(scheduleDrift('2026-01-10', '2026-01-07', daily())).toMatchObject({ status: 'ahead', days: 3, label: '3 days ahead' });
        expect(scheduleDrift('2026-01-10', '2026-01-15', daily())).toMatchObject({ status: 'behind', days: 5, label: '5 days behind' });
    });

    it('plans the end as the day the last sitting falls on from the family’s today, whatever the device’s', () => {
        expect(plannedEndDate(daily(), 3)).toBe('2026-03-12');
        expect(plannedEndDate(daily('2026-03-20'), 1)).toBe('2026-03-20');
        expect(plannedEndDate(daily(), 0)).toBeNull();
    });
});

describe('what deleting a task loses', () => {
    it('counts updates other than drafts, files on the task and its updates, response fields and notes', () => {
        const busy = aTask({
            id: 'busy',
            sortOrder: 0,
            title: 'Read',
            notes: 'Chapter one',
            attachments: [{ id: 'f', name: 'a', type: 'x', url: 'u', kind: null, sizeBytes: null, width: null, height: null, durationSec: null, thumbnailUrl: null, thumbnailWidth: null, thumbnailHeight: null, blurhash: null, waveformPeaks: null, createdAt: '' }],
            updates: [anUpdate({ id: 'u1' }), anUpdate({ id: 'draft', isDraft: true })],
        });
        const quiet = aTask({ id: 'quiet', sortOrder: 1 });
        expect(taskHasData(busy)).toBe(true);
        expect(taskHasData(quiet)).toBe(false);
        expect(taskHasData(dayBreak('b', 2))).toBe(false);
        const impact = deletionImpact(['busy', 'quiet', 'gone'], new Map([['busy', busy], ['quiet', quiet]]));
        expect(impact.safeTasks).toEqual(['quiet', 'gone']);
        expect(impact.message).toBe('"Read" has 1 update, 1 file, saved notes. This data will be permanently deleted.');
    });
});
