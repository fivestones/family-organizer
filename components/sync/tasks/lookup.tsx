'use client';

import React, { createContext, useContext, useMemo } from 'react';
import type { GradeType, Task } from '@/lib/data';

// What the pieces of a task series need to put a name to an id: who made an update, which grade scale a grade is
// on, and what a response field is called. The checklist knows all three and provides them to what it draws.

interface TaskLookup {
    memberName(id: string | null | undefined): string | null;
    gradeType(id: string | null | undefined): GradeType | null;
    fieldLabel(id: string | null | undefined): string | null;
}

const NOBODY: TaskLookup = { memberName: () => null, gradeType: () => null, fieldLabel: () => null };

const TaskLookupContext = createContext<TaskLookup>(NOBODY);

export function TaskLookupProvider({
    memberNames,
    gradeTypes,
    tasks,
    children,
}: {
    memberNames?: Record<string, string>;
    gradeTypes?: readonly GradeType[];
    tasks: readonly Task[];
    children: React.ReactNode;
}) {
    const lookup = useMemo<TaskLookup>(() => {
        const grades = new Map((gradeTypes ?? []).map((gradeType) => [gradeType.id, gradeType]));
        const labels = new Map(tasks.flatMap((task) => task.responseFields.map((field) => [field.id, field.label] as const)));
        return {
            memberName: (id) => (id ? memberNames?.[id] ?? null : null),
            gradeType: (id) => (id ? grades.get(id) ?? null : null),
            fieldLabel: (id) => (id ? labels.get(id) ?? null : null),
        };
    }, [memberNames, gradeTypes, tasks]);
    return <TaskLookupContext.Provider value={lookup}>{children}</TaskLookupContext.Provider>;
}

export const useTaskLookup = () => useContext(TaskLookupContext);
