import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    areTodayTasksFinished,
    canPullForward,
    countCompletedTaskDayBlocks,
    countTaskDayBlocks,
    currentTaskDayBlockIndex,
    deletionImpact,
    plannedEndDate,
    scheduleDrift,
    taskDayBlocks,
    taskHasData,
    taskSchedulePreview,
} from '@family-organizer/data';
import { aTask, anUpdate, dayBreak, doneTask } from '@/test/utils/tasks';
import { aChore } from '../../utils/chores';

// The same cases the old suite holds for a series against its chore's calendar, and for what deleting a task
// loses, over the data layer's own tasks.

const daily = (seriesStartDate: string | null = null) => ({ chore: aChore({ startDate: '2026-01-01', rrule: 'RRULE:FREQ=DAILY' }), seriesStartDate });

afterEach(() => vi.useRealTimers());

describe('a series against its chore’s days', () => {
    it('separates the plan from where the rolling queue now puts each task', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-04-03T12:00:00Z'));
        const schedule = { chore: aChore({ startDate: '2026-04-01', rrule: 'RRULE:FREQ=DAILY' }), seriesStartDate: '2026-04-01' };
        const tasks = [doneTask('done', 0, '2026-04-01'), dayBreak('break-1', 1), aTask({ id: 'current', sortOrder: 2, workflowState: 'in_progress' }), dayBreak('break-2', 3), aTask({ id: 'next', sortOrder: 4 })];
        const preview = taskSchedulePreview(schedule, tasks);
        expect(preview.done).toEqual({ plannedDateKey: '2026-04-01', projectedDateKey: null, completedDateKey: '2026-04-01' });
        expect(preview.current).toEqual({ plannedDateKey: '2026-04-02', projectedDateKey: '2026-04-03', completedDateKey: null });
        expect(preview.next).toEqual({ plannedDateKey: '2026-04-03', projectedDateKey: '2026-04-04', completedDateKey: null });
    });

    it('counts sittings, ignoring empty ones and headings, and finds the first unfinished', () => {
        expect(countTaskDayBlocks([aTask({ id: 'a', sortOrder: 0 }), aTask({ id: 'b', sortOrder: 1 })])).toBe(1);
        expect(countTaskDayBlocks([])).toBe(0);
        expect(countTaskDayBlocks([dayBreak('x', 0), dayBreak('y', 1)])).toBe(0);
        expect(countTaskDayBlocks([dayBreak('lead', 0), aTask({ id: 'a', sortOrder: 1 }), dayBreak('b1', 2), dayBreak('b2', 3), aTask({ id: 'b', sortOrder: 4 }), dayBreak('tail', 5)])).toBe(2);
        const withHeading = [aTask({ id: 'heading', sortOrder: 0 }), aTask({ id: 'child', sortOrder: 1, parentId: 'heading' }), dayBreak('b', 2), aTask({ id: 'later', sortOrder: 3 })];
        expect(taskDayBlocks(withHeading).map((block) => block.tasks.map((task) => task.id))).toEqual([['child'], ['later']]);

        const tasks = [doneTask('a', 0, '2026-01-01'), dayBreak('b', 1), aTask({ id: 'c', sortOrder: 2 }), doneTask('d', 3, '2026-01-02')];
        expect(countCompletedTaskDayBlocks(tasks)).toBe(1);
        expect(currentTaskDayBlockIndex(tasks)).toBe(1);
        expect(currentTaskDayBlockIndex([doneTask('a', 0, '2026-01-01')])).toBe(1);
    });

    it('lets another sitting be brought forward only when the series allows it and one is left', () => {
        const tasks = [aTask({ id: 'a', sortOrder: 0 }), dayBreak('b', 1), aTask({ id: 'c', sortOrder: 2 }), dayBreak('d', 3), aTask({ id: 'e', sortOrder: 4 })];
        expect(canPullForward(false, tasks, 0)).toBe(false);
        expect(canPullForward(true, tasks, 0)).toBe(true);
        expect(canPullForward(true, tasks, 1)).toBe(true);
        expect(canPullForward(true, tasks, 2)).toBe(false);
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

    it('plans the end as the day the last sitting falls on from today', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-03-10T12:00:00Z'));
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
