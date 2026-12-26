import type { Task, TaskSeries, TaskUpdate } from '@family-organizer/data';

// Tasks and their updates as the data layer gives them, for tests of the logic over them.

export function aTask(overrides: Partial<Task> & Pick<Task, 'id' | 'sortOrder'>): Task {
    return {
        seriesId: 'series-1',
        parentId: null,
        title: overrides.id,
        notes: null,
        indentationLevel: 0,
        isDayBreak: false,
        weight: null,
        specificTime: null,
        overrideWorkAhead: null,
        workflowState: 'not_started',
        lastActiveState: 'not_started',
        childTasksComplete: true,
        completedAt: null,
        completedOn: null,
        deferredUntil: null,
        notedUntil: null,
        isNotedIndefinitely: false,
        createdAt: '2026-03-01T00:00:00.000Z',
        attachments: [],
        responseFields: [],
        updates: [],
        ...overrides,
    };
}

/** A task that is done, done for `day`. */
export const doneTask = (id: string, sortOrder: number, day: string, overrides: Partial<Task> = {}) =>
    aTask({ id, sortOrder, workflowState: 'done', completedOn: day, completedAt: `${day}T12:00:00.000Z`, ...overrides });

export const dayBreak = (id: string, sortOrder: number) => aTask({ id, sortOrder, isDayBreak: true });

let nextUpdate = 1;

export function anUpdate(overrides: Partial<TaskUpdate> = {}): TaskUpdate {
    return {
        id: `update-${nextUpdate++}`,
        taskId: 'task-1',
        actorId: null,
        affectedPersonId: null,
        replyToId: null,
        fromState: 'not_started',
        toState: 'not_started',
        note: null,
        isDraft: false,
        scheduledFor: '2026-03-10',
        restoreTiming: null,
        gradeTypeId: null,
        gradeNumericValue: null,
        gradeDisplayValue: null,
        gradeIsProvisional: null,
        createdAt: '2026-03-10T12:00:00.000Z',
        attachments: [],
        responseValues: [],
        ...overrides,
    };
}

export function aSeries(overrides: Partial<TaskSeries> & Pick<TaskSeries, 'id'>): TaskSeries {
    return {
        name: overrides.id,
        description: null,
        familyMemberId: null,
        choreId: null,
        dependsOnSeriesId: null,
        startDate: null,
        targetEndDate: null,
        plannedEndDate: null,
        baselineDayBreakCount: null,
        workAheadAllowed: false,
        pullForwardCount: 0,
        pulledForwardOn: null,
        breakType: null,
        breakStartDate: null,
        breakDelayValue: null,
        breakDelayUnit: null,
        createdAt: '2026-03-01T00:00:00.000Z',
        updatedAt: '2026-03-01T00:00:00.000Z',
        ...overrides,
    };
}
