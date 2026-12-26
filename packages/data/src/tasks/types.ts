import type { Day } from '../chores/types';

// A task series is a queue of tasks a person works through in order, a few at a time, each time its chore comes
// round. Day breaks divide the queue into the sittings it is done in.

export const TASK_ACTIVE_STATES = ['not_started', 'in_progress'] as const;
export const TASK_BUCKET_STATES = ['blocked', 'skipped', 'needs_review', 'done'] as const;
export const TASK_WORKFLOW_STATES = [...TASK_ACTIVE_STATES, ...TASK_BUCKET_STATES] as const;

/** Waiting to be done: where a task goes back to when it leaves a bucket. */
export type TaskActiveState = (typeof TASK_ACTIVE_STATES)[number];
/** Out of the queue until someone moves it back: stuck, passed over, waiting for a parent, or finished. */
export type TaskBucketState = (typeof TASK_BUCKET_STATES)[number];
export type TaskWorkflowState = (typeof TASK_WORKFLOW_STATES)[number];
/** When a task taken out of a bucket comes back into the queue: at once, or on its chore's next day. */
export type TaskRestoreTiming = 'now' | 'next_scheduled';

export type TaskResponseFieldType = 'rich_text' | 'photo' | 'video' | 'audio' | 'file';

export interface TaskSeries {
    id: string;
    name: string;
    description: string | null;
    /** Whose series it is. A series with nobody, or with no chore, is a draft. */
    familyMemberId: string | null;
    /** The chore whose turn brings its tasks up. */
    choreId: string | null;
    dependsOnSeriesId: string | null;
    startDate: Day | null;
    targetEndDate: Day | null;
    /** When it was planned to end, and how many day breaks it had then, to say how far ahead or behind it is. */
    plannedEndDate: Day | null;
    baselineDayBreakCount: number | null;
    workAheadAllowed: boolean;
    /** How many sittings on from the day's own have been brought forward, and the family's day that was for: on any other it counts for nothing. */
    pullForwardCount: number;
    pulledForwardOn: Day | null;
    breakType: string | null;
    breakStartDate: Day | null;
    breakDelayValue: number | null;
    breakDelayUnit: string | null;
    /** ISO 8601. */
    createdAt: string;
    updatedAt: string;
}

/** A file: on a task, on an update to it, or handed in. */
export interface TaskFile {
    id: string;
    name: string;
    /** Its media type. */
    type: string;
    /** Its key in object storage. */
    url: string;
    kind: string | null;
    sizeBytes: number | null;
    width: number | null;
    height: number | null;
    durationSec: number | null;
    thumbnailUrl: string | null;
    thumbnailWidth: number | null;
    thumbnailHeight: number | null;
    blurhash: string | null;
    waveformPeaks: number[] | null;
    /** ISO 8601. */
    createdAt: string;
}

/** Something a parent asks for when a task is handed in. */
export interface TaskResponseField {
    id: string;
    taskId: string;
    type: TaskResponseFieldType;
    label: string;
    description: string | null;
    weight: number;
    required: boolean;
    sortOrder: number;
}

/** What was handed in for one response field. */
export interface TaskResponseValue {
    id: string;
    updateId: string;
    fieldId: string;
    richTextContent: string | null;
    fileUrl: string | null;
    fileName: string | null;
    fileType: string | null;
    fileSizeBytes: number | null;
    thumbnailUrl: string | null;
}

/** One step in a task's life: it moved from one state to another, or someone said something about it. */
export interface TaskUpdate {
    id: string;
    taskId: string;
    /** Who made it. */
    actorId: string | null;
    /** Whose work it was about. */
    affectedPersonId: string | null;
    /** The hand-in a parent's feedback answers. */
    replyToId: string | null;
    fromState: TaskWorkflowState;
    toState: TaskWorkflowState;
    note: string | null;
    /** A response still being written, which has moved nothing. */
    isDraft: boolean;
    /** The day it was for. */
    scheduledFor: Day;
    restoreTiming: TaskRestoreTiming | null;
    gradeTypeId: string | null;
    gradeNumericValue: number | null;
    gradeDisplayValue: string | null;
    gradeIsProvisional: boolean | null;
    /** ISO 8601. */
    createdAt: string;
    attachments: TaskFile[];
    responseValues: TaskResponseValue[];
}

export interface Task {
    id: string;
    seriesId: string;
    parentId: string | null;
    title: string;
    notes: string | null;
    sortOrder: number;
    indentationLevel: number;
    /** Ends one sitting's tasks. */
    isDayBreak: boolean;
    weight: number | null;
    /** `HH:MM`. */
    specificTime: string | null;
    /** Whether it may be done ahead of its day; `null` means as its series says. */
    overrideWorkAhead: boolean | null;
    workflowState: TaskWorkflowState;
    lastActiveState: TaskActiveState;
    /** False while a task with sub-tasks still has one unfinished. */
    childTasksComplete: boolean;
    /** ISO 8601. */
    completedAt: string | null;
    /** The day it was done for, which is the day it was showing on and not always the day of `completedAt`. */
    completedOn: Day | null;
    deferredUntil: Day | null;
    notedUntil: Day | null;
    isNotedIndefinitely: boolean;
    /** ISO 8601. */
    createdAt: string;
    attachments: TaskFile[];
    responseFields: TaskResponseField[];
    /** Newest last. */
    updates: TaskUpdate[];
}

/** A series with its tasks in order. */
export interface SeriesWithTasks {
    series: TaskSeries;
    tasks: Task[];
}
