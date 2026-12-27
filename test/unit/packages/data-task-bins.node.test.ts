import { describe, expect, it } from 'vitest';
import { buildTaskBinEntries, countTasksNeedingReview, groupByAttention, reviewQueue, type Task, type TaskBinSeries, type TaskBinSource } from '@family-organizer/data';
import { aTask, anUpdate } from '../../utils/tasks';
import { aChore } from '../../utils/chores';

// The same cases the old suite holds for the task bins, over the data layer's own series and tasks.

const SERIES: TaskBinSeries = {
    id: 'series-1',
    name: 'Science',
    startDate: '2026-03-18',
    familyMemberId: 'kid-a',
    chore: aChore({ startDate: '2026-03-18', rrule: 'FREQ=DAILY' }),
};

const source = (tasks: Task[], series: TaskBinSeries = SERIES): TaskBinSource => ({ series, tasks });
const task = (id: string, sortOrder: number, overrides: Partial<Task> = {}) => aTask({ id, sortOrder, title: `Task ${id}`, seriesId: SERIES.id, ...overrides });

describe('the task bins', () => {
    it('marks a later sitting as overdue, and says how late', () => {
        const entries = buildTaskBinEntries([source([task('task-1', 1), task('break-1', 2, { isDayBreak: true }), task('task-2', 3)])], {}, '2026-03-20');
        const overdue = entries.find((entry) => entry.task.id === 'task-2');
        expect(overdue?.lateness).toMatchObject({ kind: 'overdue', label: '1 day overdue', scheduledDate: '2026-03-19' });
    });

    it('measures a late hand-in from the update that handed it in', () => {
        const handedIn = task('task-1', 0, {
            workflowState: 'needs_review',
            updates: [
                anUpdate({ fromState: 'needs_review', toState: 'needs_review', note: 'General feedback after submission', scheduledFor: '2026-03-20', createdAt: '2026-03-20T12:00:00.000Z' }),
                anUpdate({
                    fromState: 'in_progress',
                    toState: 'needs_review',
                    scheduledFor: '2026-03-19',
                    createdAt: '2026-03-19T12:00:00.000Z',
                    responseValues: [{ id: 'v1', updateId: 'u', fieldId: 'f', richTextContent: '<p>Here is my answer.</p>', fileUrl: null, fileName: null, fileType: null, fileSizeBytes: null, thumbnailUrl: null }],
                }),
            ],
        });
        const [entry] = buildTaskBinEntries([source([handedIn])], {}, '2026-03-20');
        expect(entry?.lateness).toMatchObject({ kind: 'submitted_late', label: 'submitted 1 day late', referenceDate: '2026-03-19' });
    });

    it('keeps a noted late task out of needing attention', () => {
        const entries = buildTaskBinEntries([source([task('task-1', 0, { notedUntil: '2026-03-25' })])], { showNoted: true }, '2026-03-20');
        const grouped = groupByAttention(entries);
        expect(entries[0]?.lateness?.label).toBe('2 days overdue');
        expect(grouped.needsAttention).toHaveLength(0);
        expect(grouped.all).toHaveLength(1);
        expect(groupByAttention(entries, { showNoted: true }).needsAttention).toHaveLength(1);
    });

    it('filters by status, by whose series it is, and by series, and hides noted tasks unless asked', () => {
        const other: TaskBinSeries = { ...SERIES, id: 'series-2', name: 'Maths', familyMemberId: 'kid-b' };
        const sources = [source([task('a', 0, { workflowState: 'blocked' }), task('b', 1, { notedUntil: '2026-03-25' })]), source([task('c', 0)], other)];
        const ids = (filters: Parameters<typeof buildTaskBinEntries>[1]) => buildTaskBinEntries(sources, filters, '2026-03-20').map((entry) => entry.task.id);
        expect(ids({})).toEqual(['a', 'c']);
        expect(ids({ showNoted: true })).toEqual(['a', 'b', 'c']);
        expect(ids({ status: 'blocked' })).toEqual(['a']);
        expect(ids({ familyMemberId: 'kid-b' })).toEqual(['c']);
        expect(ids({ taskSeriesId: 'series-1', showNoted: true })).toEqual(['a', 'b']);
    });
});

describe('the review queue', () => {
    it('lists what was handed in across series, longest-waiting first, and counts it', () => {
        const tasks = [
            task('newer', 0, { workflowState: 'needs_review', updates: [anUpdate({ createdAt: '2026-03-20T10:00:00.000Z' })] }),
            task('older', 1, { workflowState: 'needs_review', updates: [anUpdate({ createdAt: '2026-03-19T10:00:00.000Z' })] }),
            task('done', 2, { workflowState: 'done' }),
            task('todo', 3),
            task('break', 4, { workflowState: 'needs_review', isDayBreak: true }),
        ];
        const queue = reviewQueue(buildTaskBinEntries([source(tasks)], { showNoted: true }, '2026-03-20'));
        expect(queue.map((entry) => entry.task.id)).toEqual(['older', 'newer']);
        expect(countTasksNeedingReview(tasks)).toBe(2);
    });
});
