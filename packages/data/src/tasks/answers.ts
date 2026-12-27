import type { TaskResponseValueInput } from './mutations';
import { hasResponseContent, latestDraft, sortUpdates, topLevelUpdates } from './progress';
import type { Task, TaskResponseField, TaskResponseValue, TaskWorkflowState } from './types';

// The answers to what a task asks for, by field, as a form shows them and sends them. A form shows the answers so far with
// what has been changed over them. What it saves are new answers: the ones saved before stay with the update they were
// part of, so that a parent can see what was handed in each time.

export type Answers = Readonly<Record<string, TaskResponseValueInput>>;

type Answer = Pick<TaskResponseValueInput, 'richTextContent' | 'fileUrl'>;

/** Whether there is anything in an answer: writing, and not only the page it would be on, or a file. */
export function hasAnswer(value: Answer | null | undefined): boolean {
    const words = value?.richTextContent?.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();
    return Boolean(words || value?.fileUrl?.trim());
}

const isHandedIn = (state: TaskWorkflowState) => state === 'needs_review' || state === 'done';

function toInput({ fieldId, richTextContent, fileUrl, fileName, fileType, fileSizeBytes, thumbnailUrl }: TaskResponseValue): TaskResponseValueInput {
    return { fieldId, richTextContent, fileUrl, fileName, fileType, fileSizeBytes, thumbnailUrl };
}

/**
 * Each field's latest answer. A task is handed in whole, so nothing is looked for further back than that; an update on the
 * way there holds only what was changed. An answer in a draft names itself, since saving it is what ends the draft.
 */
export function answersSoFar(task: Pick<Task, 'updates'>): Answers {
    const answers: Record<string, TaskResponseValueInput> = {};
    for (const update of sortUpdates(topLevelUpdates(task))) {
        for (const value of update.responseValues) answers[value.fieldId] ??= toInput(value);
        if (isHandedIn(update.toState) && hasResponseContent(update)) break;
    }
    for (const value of latestDraft(task)?.responseValues ?? []) if (hasAnswer(value)) answers[value.fieldId] = { ...toInput(value), existingValueId: value.id };
    return answers;
}

/**
 * What to save of a form. Handing a task in sends every answer, and any other step only those that were changed. A parent who
 * changes no answer is moving the task and not handing it in.
 */
export function answersToSend({ fields, soFar, changed, nextState, isParent }: { fields: ReadonlyArray<Pick<TaskResponseField, 'id'>>; soFar: Answers; changed: Answers; nextState: TaskWorkflowState; isParent: boolean }): TaskResponseValueInput[] {
    const isWhole = isHandedIn(nextState) && (!isParent || Object.keys(changed).length > 0);
    return fields
        .filter(({ id }) => (isWhole ? hasAnswer(changed[id] ?? soFar[id]) : changed[id]))
        .map(({ id }) => ({ ...(changed[id] ?? soFar[id]), fieldId: id, existingValueId: soFar[id]?.existingValueId ?? null }));
}
