import type { Task, TaskNode } from '@/lib/data';

// The editor's document, a flat list of task lines, as the data layer's tasks and back.

interface EditorDocument {
    type?: string;
    content?: any[];
    [key: string]: unknown;
}

/** The document's lines as the series saves them. */
export function taskNodesFromDocument(document: EditorDocument): TaskNode[] {
    return (document.content || [])
        .filter((node) => node?.type === 'taskItem' && node.attrs)
        .map((node) => {
            const isDayBreak = Boolean(node.attrs.isDayBreak);
            return {
                id: node.attrs.id as string,
                title: isDayBreak ? '' : node.content?.[0]?.text || '',
                indentationLevel: Number(node.attrs.indentationLevel || 0),
                isDayBreak,
            };
        });
}

/**
 * The document as the scheduler reads a series: order, titles, breaks and headings from the document, and where
 * each saved task stands from what is saved. A line not saved yet waits to be done.
 */
export function schedulerTasksFromDocument(document: EditorDocument, saved: readonly Task[]): Task[] {
    const savedById = new Map(saved.map((task) => [task.id, task]));
    const stack: Array<{ id: string; indentationLevel: number }> = [];
    const tasks: Task[] = [];
    const content = document.content || [];
    for (let order = 0; order < content.length; order += 1) {
        const node = content[order];
        if (node?.type !== 'taskItem') continue;
        const id = typeof node.attrs?.id === 'string' && node.attrs.id ? node.attrs.id : `draft-${order}`;
        const indentationLevel = Number(node.attrs?.indentationLevel || 0);
        const isDayBreak = Boolean(node.attrs?.isDayBreak);
        while (stack.length > 0 && (stack[stack.length - 1] as { indentationLevel: number }).indentationLevel >= indentationLevel) stack.pop();
        const parent = isDayBreak ? null : stack[stack.length - 1] || null;
        const held = savedById.get(id);
        tasks.push({
            seriesId: held?.seriesId ?? '',
            notes: held?.notes ?? null,
            weight: held?.weight ?? null,
            specificTime: held?.specificTime ?? null,
            overrideWorkAhead: held?.overrideWorkAhead ?? null,
            workflowState: held?.workflowState ?? 'not_started',
            lastActiveState: held?.lastActiveState ?? 'not_started',
            childTasksComplete: held?.childTasksComplete ?? true,
            completedAt: held?.completedAt ?? null,
            completedOn: held?.completedOn ?? null,
            deferredUntil: held?.deferredUntil ?? null,
            notedUntil: held?.notedUntil ?? null,
            isNotedIndefinitely: held?.isNotedIndefinitely ?? false,
            createdAt: held?.createdAt ?? '',
            attachments: held?.attachments ?? [],
            responseFields: held?.responseFields ?? [],
            updates: held?.updates ?? [],
            id,
            title: isDayBreak ? '' : node.content?.find((child: any) => child?.type === 'text')?.text || '',
            sortOrder: order,
            indentationLevel,
            isDayBreak,
            parentId: parent ? parent.id : null,
        });
        if (isDayBreak) stack.length = 0;
        else stack.push({ id, indentationLevel });
    }
    return tasks;
}

/** Puts saved tasks back into the document where they were, for tasks that may not go without asking. */
export function restoreTaskNodes(document: EditorDocument, tasks: readonly Task[]): EditorDocument {
    const content = [...(document.content || [])];
    const present = new Set(content.filter((node) => node?.type === 'taskItem' && node?.attrs?.id).map((node) => node.attrs.id as string));
    for (const task of [...tasks].sort((left, right) => left.sortOrder - right.sortOrder)) {
        if (!task.id || present.has(task.id)) continue;
        const node = {
            type: 'taskItem',
            attrs: { id: task.id, indentationLevel: task.indentationLevel || 0, isDayBreak: task.isDayBreak },
            ...(!task.isDayBreak && task.title ? { content: [{ type: 'text', text: task.title }] } : {}),
        };
        content.splice(Math.max(0, Math.min(task.sortOrder || 0, content.length)), 0, node);
        present.add(task.id);
    }
    return { ...document, type: document.type || 'doc', content };
}
