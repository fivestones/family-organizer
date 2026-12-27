import { describe, expect, it } from 'vitest';
import {
    answersSoFar,
    answersToSend,
    childProgressPercent,
    derivedParentState,
    feedbackReplies,
    hasFeedbackContent,
    hasStateTransition,
    hasVisibleTaskSeriesContent,
    latestFeedbackThread,
    latestResponseThread,
    taskHistoryEntries,
    taskResponseSubmissions,
    taskSeriesProgress,
    tasksMissingRequiredResponses,
    type TaskUpdate,
    type TaskWorkflowState,
} from '@family-organizer/data';
import { aTask, anUpdate, doneTask } from '@/test/utils/tasks';

// The same cases the old suites hold for task progress and its threads of hand-ins and feedback, over the data
// layer's own tasks and updates. A reply names the hand-in it answers; the old suite nested it inside instead.

const at = (ms: number) => new Date(ms).toISOString();
const update = (id: string, ms: number, overrides: Partial<TaskUpdate> = {}) => anUpdate({ id, createdAt: at(ms), fromState: 'in_progress', toState: 'in_progress', ...overrides });
const answer = (text: string) => [{ id: `value-${text}`, updateId: '', fieldId: 'field-1', richTextContent: `<p>${text}</p>`, fileUrl: null, fileName: null, fileType: null, fileSizeBytes: null, thumbnailUrl: null }];
const withUpdates = (updates: TaskUpdate[]) => aTask({ id: 'task-1', sortOrder: 1, updates });

describe('hand-ins and feedback', () => {
    it('lists what was handed in for review before what is still in progress', () => {
        const submissions = taskResponseSubmissions(
            withUpdates([
                update('response-in-progress', 3_000, { toState: 'in_progress', responseValues: answer('Working on it') }),
                update('response-review', 2_000, { toState: 'needs_review', responseValues: answer('Ready for review') }),
                update('response-done', 1_000, { toState: 'done', responseValues: answer('Completed') }),
            ])
        );
        expect(submissions.map((entry) => entry.update.id)).toEqual(['response-review', 'response-done', 'response-in-progress']);
        expect(submissions.map((entry) => entry.isSubmittedForReview)).toEqual([true, true, false]);
    });

    it('shows the latest hand-in with its feedback even when later updates say nothing', () => {
        const task = withUpdates([
            update('submission-1', 1_000, { responseValues: answer('Initial answer') }),
            update('feedback-1', 2_000, { replyToId: 'submission-1', note: 'Please explain this more clearly.' }),
            update('noop-1', 3_000, { note: '   ' }),
        ]);
        const thread = latestFeedbackThread(task);
        expect(thread?.submission.id).toBe('submission-1');
        expect(thread?.feedbackReplies.map((reply) => reply.id)).toEqual(['feedback-1']);
    });

    it('stops showing older feedback once something newer has been handed in', () => {
        const task = withUpdates([
            update('submission-1', 1_000, { responseValues: answer('Initial answer') }),
            update('feedback-1', 2_000, { replyToId: 'submission-1', note: 'Please revise this.' }),
            update('submission-2', 4_000, { responseValues: answer('Revised answer') }),
        ]);
        expect(latestFeedbackThread(task)).toBeNull();
        expect(latestResponseThread(task)).toMatchObject({ submission: { id: 'submission-2' }, feedbackReplies: [] });
    });

    it('counts a grade alone as feedback, and keeps replies oldest first', () => {
        const replies = [
            update('feedback-2', 3_000, { replyToId: 'submission-1', gradeDisplayValue: 'A-', gradeNumericValue: 91 }),
            update('feedback-1', 2_000, { replyToId: 'submission-1', note: 'Nice improvement.' }),
        ];
        expect(hasFeedbackContent(replies[0]!)).toBe(true);
        expect(feedbackReplies({ id: 'submission-1' }, replies).map((reply) => reply.id)).toEqual(['feedback-1', 'feedback-2']);
    });

    it('shows a reply that only moved the task as a history entry of its own', () => {
        const submission = update('submission-1', 1_000, { toState: 'needs_review', responseValues: answer('Initial answer') });
        const statusOnly = update('feedback-1', 2_000, { replyToId: 'submission-1', fromState: 'needs_review', toState: 'in_progress' });
        expect(hasStateTransition(statusOnly)).toBe(true);
        expect(hasFeedbackContent(statusOnly)).toBe(false);
        expect(feedbackReplies(submission, [statusOnly])).toEqual([]);
        expect(taskHistoryEntries(withUpdates([submission, statusOnly])).map((entry) => entry.id)).toEqual(['feedback-1', 'submission-1']);
    });
});

describe('a heading over sub-tasks', () => {
    const states = (...values: TaskWorkflowState[]) => values.map((workflowState) => ({ workflowState }));

    it('is done only when every sub-task is', () => {
        expect(derivedParentState(states('done', 'done'))).toBe('done');
    });

    it('waits for review when every sub-task is done or waiting', () => {
        expect(derivedParentState(states('done', 'needs_review'))).toBe('needs_review');
        expect(derivedParentState(states('needs_review', 'needs_review'))).toBe('needs_review');
    });

    it('is blocked if any is, and skipped if any is and none is blocked', () => {
        expect(derivedParentState(states('blocked', 'done'))).toBe('blocked');
        expect(derivedParentState(states('blocked', 'skipped'))).toBe('blocked');
        expect(derivedParentState(states('skipped', 'done'))).toBe('skipped');
        expect(derivedParentState(states('skipped', 'not_started'))).toBe('skipped');
    });

    it('is in progress once work has started, and not started until it has', () => {
        expect(derivedParentState(states('done', 'not_started'))).toBe('in_progress');
        expect(derivedParentState(states('in_progress', 'not_started'))).toBe('in_progress');
        expect(derivedParentState(states('needs_review', 'not_started'))).toBe('in_progress');
        expect(derivedParentState(states('not_started', 'not_started'))).toBe('not_started');
    });

    it('is as far through as its sub-tasks done or handed in', () => {
        const tasks = [
            aTask({ id: 'parent', sortOrder: 0 }),
            aTask({ id: 'child-1', sortOrder: 1, parentId: 'parent', workflowState: 'done' }),
            aTask({ id: 'child-2', sortOrder: 2, parentId: 'parent', workflowState: 'needs_review' }),
            aTask({ id: 'child-3', sortOrder: 3, parentId: 'parent', workflowState: 'in_progress' }),
        ];
        expect(childProgressPercent('parent', tasks)).toBe(67);
        expect(childProgressPercent('parent', [tasks[0]!, aTask({ id: 'c', sortOrder: 1, parentId: 'parent' })])).toBe(0);
        expect(childProgressPercent('child-1', tasks)).toBeNull();
    });
});

describe('a series’ progress on a day', () => {
    it('counts what is done of the tasks showing, leaving out headings', () => {
        const tasks = [aTask({ id: 'heading', sortOrder: 0 }), doneTask('a', 1, '2026-03-10', { parentId: 'heading' }), aTask({ id: 'b', sortOrder: 2, parentId: 'heading' }), aTask({ id: 'c', sortOrder: 3 })];
        expect(taskSeriesProgress(tasks, tasks)).toBeCloseTo(1 / 3);
        expect(taskSeriesProgress([], tasks)).toBeNull();
    });

    it('keeps a series showing for tasks stuck or waiting, but not for old finished ones', () => {
        expect(hasVisibleTaskSeriesContent([], [doneTask('old', 1, '2026-03-01')])).toBe(false);
        expect(hasVisibleTaskSeriesContent([], [aTask({ id: 'stuck', sortOrder: 1, workflowState: 'blocked' })])).toBe(true);
    });

    it('names the tasks still owed a required response before the chore can be checked off', () => {
        const field = { id: 'field-1', taskId: 'essay', type: 'rich_text' as const, label: 'Essay', description: null, weight: 0, required: true, sortOrder: 0 };
        const owed = aTask({ id: 'essay', sortOrder: 1, responseFields: [field] });
        const draftOnly = aTask({ id: 'essay', sortOrder: 1, responseFields: [field], updates: [update('draft', 1_000, { isDraft: true, responseValues: answer('half') })] });
        const handedIn = aTask({ id: 'essay', sortOrder: 1, responseFields: [field], updates: [update('in', 1_000, { responseValues: answer('all') })] });
        expect(tasksMissingRequiredResponses([owed], [owed]).map((task) => task.id)).toEqual(['essay']);
        expect(tasksMissingRequiredResponses([draftOnly], [draftOnly])).toHaveLength(1);
        expect(tasksMissingRequiredResponses([handedIn], [handedIn])).toEqual([]);
    });
});

describe('the answers to what a task asks for', () => {
    const [essay, photo] = ['essay', 'photo'];
    const words = (fieldId: string, richTextContent: string | null, id = `${fieldId}-value`) => ({ id, updateId: '', fieldId, richTextContent, fileUrl: null, fileName: null, fileType: null, fileSizeBytes: null, thumbnailUrl: null });
    const at = (hour: number) => `2026-03-10T${String(hour).padStart(2, '0')}:00:00.000Z`;
    const textOf = (task: Parameters<typeof answersSoFar>[0]) => Object.fromEntries(Object.entries(answersSoFar(task)).map(([fieldId, answer]) => [fieldId, answer.richTextContent]));

    it('are each field’s latest, whichever update it was saved with, whatever a parent has said since', () => {
        const updates = [
            anUpdate({ id: 'first', toState: 'in_progress', createdAt: at(8), responseValues: [words(essay, '<p>One</p>'), words(photo, '<p>A</p>')] }),
            anUpdate({ toState: 'in_progress', createdAt: at(9), responseValues: [words(essay, '<p>Two</p>')] }),
            anUpdate({ replyToId: 'first', toState: 'in_progress', createdAt: at(10), note: 'Go on' }),
        ];
        expect(textOf({ updates })).toEqual({ [essay]: '<p>Two</p>', [photo]: '<p>A</p>' });
        // Saved answers are never taken over by the next save.
        expect(Object.values(answersSoFar({ updates })).some((answer) => answer.existingValueId)).toBe(false);
    });

    it('go back no further than the last time it was handed in, when one may have been left out', () => {
        const updates = [
            anUpdate({ toState: 'needs_review', createdAt: at(8), responseValues: [words(essay, '<p>One</p>'), words(photo, '<p>A</p>')] }),
            anUpdate({ toState: 'needs_review', createdAt: at(9), responseValues: [words(essay, '<p>Two</p>')] }),
            // A parent bringing it back hands nothing in.
            anUpdate({ toState: 'done', createdAt: at(10) }),
            anUpdate({ toState: 'in_progress', createdAt: at(11), responseValues: [words(essay, null)] }),
        ];
        expect(textOf({ updates })).toEqual({ [essay]: null });
        expect(textOf({ updates: updates.slice(0, 3) })).toEqual({ [essay]: '<p>Two</p>' });
    });

    it('take over those of a draft, which the next save ends', () => {
        const updates = [
            anUpdate({ toState: 'needs_review', createdAt: at(8), responseValues: [words(essay, '<p>One</p>')] }),
            anUpdate({ isDraft: true, createdAt: at(9), responseValues: [words(essay, '<p>Draft</p>', 'draft-value'), words(photo, '<p></p>')] }),
        ];
        expect(answersSoFar({ updates })).toEqual({ [essay]: expect.objectContaining({ richTextContent: '<p>Draft</p>', existingValueId: 'draft-value' }) });
    });

    it('are all sent when it is handed in, and otherwise only those that were changed', () => {
        const fields = [{ id: essay }, { id: photo }];
        const soFar = { [essay]: { fieldId: essay, richTextContent: '<p>One</p>' }, [photo]: { fieldId: photo, richTextContent: '<p>A</p>' } };
        const changed = { [essay]: { fieldId: essay, richTextContent: '<p>Two</p>', existingValueId: 'long gone' }, removed: { fieldId: 'removed', richTextContent: '<p>x</p>' } };
        const sent = (options: Partial<Parameters<typeof answersToSend>[0]>) => answersToSend({ fields, soFar, changed, nextState: 'in_progress', isParent: false, ...options }).map(({ fieldId, richTextContent, existingValueId }) => [fieldId, richTextContent, existingValueId]);
        expect(sent({})).toEqual([[essay, '<p>Two</p>', null]]);
        expect(sent({ nextState: 'needs_review' })).toEqual([[essay, '<p>Two</p>', null], [photo, '<p>A</p>', null]]);
        expect(sent({ nextState: 'done', changed: {} })).toEqual([[essay, '<p>One</p>', null], [photo, '<p>A</p>', null]]);
        // One that was emptied is saved as empty, and is not handed in.
        const emptied = { [photo]: { fieldId: photo, richTextContent: '<p></p>' } };
        expect(sent({ changed: emptied })).toEqual([[photo, '<p></p>', null]]);
        expect(sent({ changed: emptied, nextState: 'done' })).toEqual([[essay, '<p>One</p>', null]]);
        // A parent approving hands nothing in, unless they answer for the child.
        expect(sent({ nextState: 'done', isParent: true, changed: {} })).toEqual([]);
        expect(sent({ nextState: 'done', isParent: true })).toHaveLength(2);
    });

    it('count towards checking off the chore when they were saved one at a time', () => {
        const field = (id: string) => ({ id, taskId: 'report', type: 'rich_text' as const, label: id, description: null, weight: 0, required: true, sortOrder: 0 });
        const report = (...updates: TaskUpdate[]) => [aTask({ id: 'report', sortOrder: 0, workflowState: 'in_progress', responseFields: [field(essay), field(photo)], updates })];
        const saved = (fieldId: string, content = '<p>Yes</p>') => anUpdate({ toState: 'in_progress', responseValues: [words(fieldId, content)] });
        const missing = (tasks: ReturnType<typeof report>) => tasksMissingRequiredResponses(tasks, tasks).map(({ id }) => id);
        expect(missing(report(saved(essay)))).toEqual(['report']);
        expect(missing(report(saved(essay), saved(photo, '<p></p>')))).toEqual(['report']);
        expect(missing(report(saved(essay), saved(photo)))).toEqual([]);
    });
});
