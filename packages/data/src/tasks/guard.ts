import type { Task } from './types';

// What deleting a task would lose: its updates, files, response fields and notes. A task with any of these is not
// deleted without asking.

export interface TaskDataSummary {
    taskId: string;
    taskText: string;
    updateCount: number;
    attachmentCount: number;
    responseFieldCount: number;
    hasNotes: boolean;
}

export interface DeletionImpact {
    /** Tasks with something saved on them, which need a yes before they go. */
    tasksWithData: TaskDataSummary[];
    /** Tasks with nothing on them, which may go without asking. */
    safeTasks: string[];
    /** What to tell the person, for the confirmation. */
    message: string;
}

type GuardedTask = Pick<Task, 'id' | 'title' | 'isDayBreak' | 'notes' | 'attachments' | 'responseFields' | 'updates'>;

export function summarizeTaskData(task: GuardedTask): TaskDataSummary {
    const updates = task.updates.filter((update) => !update.isDraft);
    return {
        taskId: task.id,
        taskText: task.title || 'Untitled task',
        updateCount: updates.length,
        attachmentCount: task.attachments.length + updates.reduce((sum, update) => sum + update.attachments.length, 0),
        responseFieldCount: task.responseFields.length,
        hasNotes: Boolean(task.notes?.trim()),
    };
}

export function taskHasData(task: GuardedTask): boolean {
    if (task.isDayBreak) return false;
    const summary = summarizeTaskData(task);
    return summary.updateCount > 0 || summary.attachmentCount > 0 || summary.responseFieldCount > 0 || summary.hasNotes;
}

export function deletionImpact(taskIds: readonly string[], tasksById: ReadonlyMap<string, GuardedTask>): DeletionImpact {
    const tasksWithData: TaskDataSummary[] = [];
    const safeTasks: string[] = [];
    for (const id of taskIds) {
        const task = tasksById.get(id);
        if (task && taskHasData(task)) tasksWithData.push(summarizeTaskData(task));
        else safeTasks.push(id);
    }

    const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
    let message = '';
    const [only] = tasksWithData;
    if (tasksWithData.length === 1 && only) {
        const parts: string[] = [];
        if (only.updateCount > 0) parts.push(plural(only.updateCount, 'update'));
        if (only.attachmentCount > 0) parts.push(plural(only.attachmentCount, 'file'));
        if (only.responseFieldCount > 0) parts.push(plural(only.responseFieldCount, 'response field'));
        if (only.hasNotes) parts.push('saved notes');
        message = `"${only.taskText}" has ${parts.join(', ')}. This data will be permanently deleted.`;
    } else if (tasksWithData.length > 1) {
        const updates = tasksWithData.reduce((sum, task) => sum + task.updateCount, 0);
        const files = tasksWithData.reduce((sum, task) => sum + task.attachmentCount, 0);
        const parts: string[] = [];
        if (updates > 0) parts.push(plural(updates, 'update'));
        if (files > 0) parts.push(plural(files, 'file'));
        message = `${tasksWithData.length} tasks have associated data (${parts.join(', ')}). This data will be permanently deleted.`;
    }
    return { tasksWithData, safeTasks, message };
}
