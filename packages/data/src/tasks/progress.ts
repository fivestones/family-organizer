import {
    TASK_ACTIVE_STATES,
    TASK_BUCKET_STATES,
    TASK_WORKFLOW_STATES,
    type Task,
    type TaskActiveState,
    type TaskBucketState,
    type TaskUpdate,
    type TaskWorkflowState,
} from './types';

// Where a task stands, and how its updates read: what was handed in, what a parent said about it, and what to
// show of its history.

export function isTaskWorkflowState(value: unknown): value is TaskWorkflowState {
    return typeof value === 'string' && (TASK_WORKFLOW_STATES as readonly string[]).includes(value);
}

export function isTaskActiveState(value: unknown): value is TaskActiveState {
    return typeof value === 'string' && (TASK_ACTIVE_STATES as readonly string[]).includes(value);
}

export function isTaskBucketState(value: unknown): value is TaskBucketState {
    return typeof value === 'string' && (TASK_BUCKET_STATES as readonly string[]).includes(value);
}

export const isTaskDone = (task: Pick<Task, 'workflowState'>) => task.workflowState === 'done';

/** Whether a task is waiting to be done on a day: in an active state, and not put off past it. */
export function isTaskInActiveQueue(task: Pick<Task, 'workflowState' | 'deferredUntil'>, day: string): boolean {
    if (!isTaskActiveState(task.workflowState)) return false;
    return !(task.deferredUntil && task.deferredUntil > day);
}

/** The state a task with sub-tasks takes from theirs. */
export function derivedParentState(children: readonly Pick<Task, 'workflowState'>[]): TaskWorkflowState {
    const states = children.map((child) => child.workflowState);
    if (states.length === 0) return 'not_started';
    if (states.every((state) => state === 'done')) return 'done';
    if (states.every((state) => state === 'blocked')) return 'blocked';
    if (states.every((state) => state === 'skipped')) return 'skipped';
    if (states.every((state) => state === 'blocked' || state === 'skipped')) return 'blocked';
    if (states.includes('blocked')) return 'blocked';
    if (states.includes('skipped')) return 'skipped';
    if (states.every((state) => state === 'done' || state === 'needs_review')) return states.includes('needs_review') ? 'needs_review' : 'done';
    if (states.every((state) => state === 'not_started')) return 'not_started';
    if (states.includes('in_progress')) return 'in_progress';
    if (states.some((state) => state === 'done' || state === 'needs_review')) return 'in_progress';
    return 'not_started';
}

/** A task's sub-tasks. */
export function childTasks<T extends Pick<Task, 'parentId' | 'isDayBreak'>>(parentId: string, tasks: readonly T[]): T[] {
    return tasks.filter((task) => !task.isDayBreak && task.parentId === parentId);
}

export function taskHasChildren(taskId: string, tasks: readonly Pick<Task, 'parentId' | 'isDayBreak'>[]): boolean {
    return childTasks(taskId, tasks).length > 0;
}

/** A task someone does, rather than a day break or a heading over sub-tasks. */
export function isActionableTask(task: Pick<Task, 'id' | 'isDayBreak'>, tasks: readonly Pick<Task, 'parentId' | 'isDayBreak'>[]): boolean {
    return !task.isDayBreak && !taskHasChildren(task.id, tasks);
}

/** How far through its sub-tasks a heading is, as a whole percentage; `null` with none. Handed in counts as done. */
export function childProgressPercent(parentId: string, tasks: readonly Pick<Task, 'parentId' | 'isDayBreak' | 'workflowState'>[]): number | null {
    const children = childTasks(parentId, tasks);
    if (children.length === 0) return null;
    const finished = children.filter((child) => child.workflowState === 'needs_review' || child.workflowState === 'done').length;
    return Math.round((finished / children.length) * 100);
}

/**
 * A series' tasks divided at its day breaks into the sittings they are done in. A break with nothing before it,
 * or two together, makes no empty sitting.
 */
export function splitTaskDayBlocks<T extends Pick<Task, 'id' | 'parentId' | 'isDayBreak' | 'sortOrder'>>(tasks: readonly T[]): T[][] {
    const sorted = [...tasks].sort((left, right) => left.sortOrder - right.sortOrder);
    const blocks: T[][] = [];
    let current: T[] = [];
    for (const task of sorted) {
        if (task.isDayBreak) {
            if (current.length > 0) blocks.push(current);
            current = [];
        } else if (isActionableTask(task, sorted)) {
            current.push(task);
        }
    }
    if (current.length > 0) blocks.push(current);
    return blocks;
}

/** Whether a task has sub-tasks among those showing. */
export function hasScheduledChildren(parentId: string, scheduledIds: ReadonlySet<string>, tasks: readonly Pick<Task, 'id' | 'parentId' | 'isDayBreak'>[]): boolean {
    return tasks.some((task) => !task.isDayBreak && task.parentId === parentId && scheduledIds.has(task.id));
}

/** How much of the tasks showing is done, from 0 to 1; `null` when none of them is something to do. */
export function taskSeriesProgress(scheduled: readonly Task[], tasks: readonly Task[]): number | null {
    if (scheduled.length === 0) return null;
    const scheduledIds = new Set(scheduled.map((task) => task.id));
    const doable = scheduled.filter((task) => isActionableTask(task, tasks) && !hasScheduledChildren(task.id, scheduledIds, tasks));
    if (doable.length === 0) return null;
    return doable.filter(isTaskDone).length / doable.length;
}

export function bucketedTasks<T extends Task>(tasks: readonly T[], state: TaskBucketState): T[] {
    return tasks.filter((task) => isActionableTask(task, tasks) && task.workflowState === state);
}

export function taskBucketCounts(tasks: readonly Task[]): Record<TaskBucketState, number> {
    return {
        blocked: bucketedTasks(tasks, 'blocked').length,
        skipped: bucketedTasks(tasks, 'skipped').length,
        needs_review: bucketedTasks(tasks, 'needs_review').length,
        done: bucketedTasks(tasks, 'done').length,
    };
}

/**
 * Whether a series has anything to show for a day: a task showing that is something to do, or tasks stuck,
 * passed over or waiting for a parent. Tasks done on other days do not keep a series showing forever.
 */
export function hasVisibleTaskSeriesContent(scheduled: readonly Task[], tasks: readonly Task[]): boolean {
    if (scheduled.some((task) => isActionableTask(task, tasks))) return true;
    const counts = taskBucketCounts(tasks);
    return counts.blocked > 0 || counts.skipped > 0 || counts.needs_review > 0;
}

/** Whether someone has noted an overdue task, so that it stops asking for attention until a day, or for good. */
export function isTaskNoted(task: Pick<Task, 'notedUntil' | 'isNotedIndefinitely'>, today: string): boolean {
    return task.isNotedIndefinitely || Boolean(task.notedUntil && task.notedUntil >= today);
}

export function taskStatusLabel(state: TaskWorkflowState): string {
    switch (state) {
        case 'not_started':
            return 'Not started';
        case 'in_progress':
            return 'In progress';
        case 'blocked':
            return 'Blocked';
        case 'skipped':
            return 'Skipped';
        case 'needs_review':
            return 'Needs review';
        case 'done':
            return 'Done';
    }
}

export function taskProgressPlaceholder(state: TaskWorkflowState): string {
    switch (state) {
        case 'blocked':
            return 'What is blocking this task, and what would unblock it?';
        case 'skipped':
            return 'Why is this task being skipped?';
        case 'needs_review':
            return 'What should a parent review here?';
        case 'done':
            return 'How did it go?';
        case 'in_progress':
            return 'What is finished, and what is left to do?';
        case 'not_started':
            return 'Add notes, plan your approach, or leave context for later.';
    }
}

// Updates.

const time = (value: string | null | undefined) => {
    const parsed = new Date(value || '').getTime();
    return Number.isFinite(parsed) ? parsed : 0;
};

export const updateTime = (update: Pick<TaskUpdate, 'createdAt'>) => time(update.createdAt);

/** Newest first. */
export function sortUpdates<T extends Pick<TaskUpdate, 'createdAt'>>(updates: readonly T[]): T[] {
    return [...updates].sort((left, right) => updateTime(right) - updateTime(left));
}

export const nonDraftUpdates = (task: Pick<Task, 'updates'>) => task.updates.filter((update) => !update.isDraft);
/** Updates that are not a parent's reply to another. */
export const topLevelUpdates = (task: Pick<Task, 'updates'>) => nonDraftUpdates(task).filter((update) => !update.replyToId);
export const latestUpdate = (task: Pick<Task, 'updates'>): TaskUpdate | null => sortUpdates(nonDraftUpdates(task))[0] ?? null;
export const latestDraft = (task: Pick<Task, 'updates'>): TaskUpdate | null => sortUpdates(task.updates.filter((update) => update.isDraft))[0] ?? null;

const hasText = (value: string | null | undefined) => {
    const trimmed = value?.trim() || '';
    return trimmed.length > 0 && trimmed !== '<p></p>';
};

/** Whether an update hands something in: writing, or a file. */
export function hasResponseContent(update: Pick<TaskUpdate, 'responseValues'>): boolean {
    return update.responseValues.some((value) => hasText(value.richTextContent) || Boolean(value.fileUrl && value.fileUrl.trim()));
}

export function hasStateTransition(update: Pick<TaskUpdate, 'fromState' | 'toState'>): boolean {
    return update.fromState !== update.toState;
}

/** Whether an update says something: a note, a grade or a file. */
export function hasFeedbackContent(update: Pick<TaskUpdate, 'note' | 'gradeDisplayValue' | 'gradeNumericValue' | 'attachments'>): boolean {
    return Boolean(update.note?.trim()) || update.gradeDisplayValue !== null || update.gradeNumericValue !== null || update.attachments.length > 0;
}

/** A parent's replies to an update that say something, oldest first. */
export function feedbackReplies(update: Pick<TaskUpdate, 'id'>, updates: readonly TaskUpdate[]): TaskUpdate[] {
    return sortUpdates(updates.filter((reply) => reply.replyToId === update.id))
        .filter((reply) => !reply.isDraft && hasFeedbackContent(reply))
        .reverse();
}

/**
 * What a task's history shows, newest first: hand-ins, things said and moves from one state to another, each
 * hand-in placed by its latest feedback. A reply shows by itself only when it moved the task without saying
 * anything; one that says something shows under the hand-in it answers.
 */
export function taskHistoryEntries(task: Pick<Task, 'updates'>): TaskUpdate[] {
    const sortTime = (update: TaskUpdate) => (update.replyToId ? updateTime(update) : Math.max(updateTime(update), 0, ...feedbackReplies(update, task.updates).map(updateTime)));
    return nonDraftUpdates(task)
        .filter((update) => (update.replyToId ? hasStateTransition(update) && !hasFeedbackContent(update) : hasResponseContent(update) || hasFeedbackContent(update) || hasStateTransition(update)))
        .sort((left, right) => sortTime(right) - sortTime(left));
}

export function latestResponseUpdate(task: Pick<Task, 'updates'>): TaskUpdate | null {
    return sortUpdates(topLevelUpdates(task).filter(hasResponseContent))[0] ?? null;
}

const SUBMITTED_STATES: ReadonlySet<TaskWorkflowState> = new Set<TaskWorkflowState>(['needs_review', 'blocked', 'skipped', 'done']);

export interface TaskResponseSubmission {
    update: TaskUpdate;
    isSubmittedForReview: boolean;
}

/** What has been handed in for a task: what was handed in for review first, each group newest first. */
export function taskResponseSubmissions(task: Pick<Task, 'updates'>): TaskResponseSubmission[] {
    return sortUpdates(topLevelUpdates(task))
        .filter(hasResponseContent)
        .map((update) => ({ update, isSubmittedForReview: SUBMITTED_STATES.has(update.toState) }))
        .sort((left, right) => (left.isSubmittedForReview !== right.isSubmittedForReview ? (left.isSubmittedForReview ? -1 : 1) : updateTime(right.update) - updateTime(left.update)));
}

/** The latest hand-in and the feedback on it. */
export function latestResponseThread(task: Pick<Task, 'updates'>): { submission: TaskUpdate; feedbackReplies: TaskUpdate[] } | null {
    const submission = latestResponseUpdate(task);
    return submission ? { submission, feedbackReplies: feedbackReplies(submission, task.updates) } : null;
}

/** The latest hand-in, when a parent has said something about it. */
export function latestFeedbackThread(task: Pick<Task, 'updates'>): { submission: TaskUpdate; feedbackReplies: TaskUpdate[] } | null {
    const thread = latestResponseThread(task);
    return thread && thread.feedbackReplies.length > 0 ? thread : null;
}

/**
 * The tasks showing that still need a required response handed in before the chore can be checked off: those with a
 * required field and no update, other than a draft, that fills every one.
 */
export function tasksMissingRequiredResponses(visible: readonly Task[], tasks: readonly Task[]): Task[] {
    const scheduledIds = new Set(visible.map((task) => task.id));
    return visible.filter((task) => {
        if (hasScheduledChildren(task.id, scheduledIds, tasks) || isTaskDone(task)) return false;
        const required = task.responseFields.filter((field) => field.required);
        if (required.length === 0) return false;
        const handedIn = task.updates.some(
            (update) =>
                !update.isDraft &&
                required.every((field) => {
                    const value = update.responseValues.find((entry) => entry.fieldId === field.id);
                    if (!value) return false;
                    return field.type === 'rich_text' ? Boolean(value.richTextContent?.trim()) : Boolean(value.fileUrl);
                })
        );
        return !handedIn;
    });
}
