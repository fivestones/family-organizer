'use client';

import { createContext, useContext } from 'react';
import type { Task } from '@/lib/data';

// The series' tasks as they are saved, for the editor's rows and the details panel to read what each holds without
// a read of their own per task. The editor provides it from its one read of the series.

export const EditorTasksContext = createContext<ReadonlyMap<string, Task>>(new Map());

/** A task as saved, or `undefined` for a line not saved yet. */
export const useEditorTask = (taskId: string | null | undefined): Task | undefined => {
    const tasks = useContext(EditorTasksContext);
    return taskId ? tasks.get(taskId) : undefined;
};
