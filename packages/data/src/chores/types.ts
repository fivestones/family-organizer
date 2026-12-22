/** A calendar day, `YYYY-MM-DD`. */
export type Day = string;
/** A time of day, `HH:MM`. */
export type TimeOfDay = string;

/** Which moment of a routine marker or another chore a chore is timed against. */
export type AnchorEvent = 'started' | 'completed';

/**
 * When in the day a chore is due. Each way of saying so carries only what it needs: a chore due before a time has
 * a time, and one due after another chore names that chore.
 */
export type ChoreTiming =
    | { mode: 'anytime' }
    /** In one of the household's named windows, such as the morning. */
    | { mode: 'named_window'; windowKey: string | null }
    | { mode: 'before_time' | 'after_time'; time: TimeOfDay | null }
    | { mode: 'between_times'; startTime: TimeOfDay | null; endTime: TimeOfDay | null }
    /** Before or after a routine marker, such as dinner. `fallbackTime` stands in until the marker has happened. */
    | { mode: 'before_marker' | 'after_marker'; markerKey: string | null; event: AnchorEvent; fallbackTime: TimeOfDay | null }
    /** Before or after another chore. `choreId` is `null` once that chore has been deleted. */
    | { mode: 'before_chore' | 'after_chore'; choreId: string | null; event: AnchorEvent; fallbackTime: TimeOfDay | null };

/** How a chore's repeating stopped before it was paused, so resuming can put it back. */
export type ChoreScheduleEndCondition = { type: 'none' } | { type: 'until'; value: string } | { type: 'count'; count: number };

/**
 * A pause put on a chore. One with a day to come back on adds the days it skips to the chore's skipped days, and names
 * them here so that resuming takes away only those. One with none stops the chore from its first day by being there.
 */
export interface ChorePauseState {
    mode: 'bounded' | 'open-ended';
    pauseStartDate: Day;
    resumeOnDate: Day | null;
    generatedExdates: Day[];
    /** How the chore's repeat finished before the pause, which gives a rule that runs so many times those times back. */
    originalEndCondition: ChoreScheduleEndCondition;
    /** ISO 8601. */
    createdAt: string;
}

export type RotationType = 'none' | 'daily' | 'weekly' | 'monthly';

/** Who does a chore while the person whose day it is is away. */
export type TimeOffCover =
    /** Whatever the time off says for a chore it says nothing else about: the next person where it rotates, and otherwise the one named, or nobody. */
    | { kind: 'usual'; memberId: string | null }
    /** The next person in the rotation who is here, for that day. */
    | { kind: 'rotation' }
    /** `null` once they have left the family. */
    | { kind: 'person'; memberId: string | null }
    | { kind: 'none' };

export interface TimeOffJob {
    choreId: string;
    cover: TimeOffCover;
}

/** Someone away for some days, and who does their chores on them. */
export interface TimeOff {
    id: string;
    memberId: string;
    firstDay: Day;
    /** The first day they are back. */
    returnDay: Day;
    /** The days come round again every so many weeks, from one to four. `null` for once. */
    repeatWeeks: number | null;
    /** Days of the first cycle they are here after all: someone who visits is away for the rest of it. */
    daysHere: readonly Day[];
    /** The last day that can be off, for one that repeats. `null` while it goes on. */
    lastDay: Day | null;
    /** They leave and come back in the afternoon, so their morning chores go by the day before. */
    fromAfternoon: boolean;
    /** It is from everything they do, and from any chore given to them later. */
    everyChore: boolean;
    /** Who does what only they do. Nobody, when it is skipped. */
    coverBy: string | null;
    /** They give back the turns others took, from this day at the earliest. `null` when they owe none. */
    owesFrom: Day | null;
    /** The chores chosen, and any covered in a way of their own. */
    jobs: readonly TimeOffJob[];
    /** ISO 8601. `null` for one still being entered. */
    createdAt: string | null;
}

/** A time off as it is for one chore. */
export interface ChoreTimeOff extends Omit<TimeOff, 'coverBy' | 'jobs'> {
    cover: TimeOffCover;
    /** Each of its days off is a day later: it is a morning chore, and they change over in the afternoon. */
    aDayLater: boolean;
    /** Days that do not go by the cover: whoever had already done it, or nobody for a day that was over. */
    days: Readonly<Record<Day, string | null>>;
}

/** What a chore is on a day: everything about it that can change from one day on. */
export interface ChoreTerms {
    /** Where its repeat is counted from, and the first day it can be due. */
    startDate: Day;
    /** An RFC 5545 recurrence rule. `null` means once, on `startDate`. */
    rrule: string | null;
    /** It has stopped. */
    isEnded: boolean;
    /** Who it is assigned to, in the order of its rotation where it rotates. */
    assigneeIds: readonly string[];
    rotationType: RotationType;
    /** Done together: everyone assigned completes it for themselves. */
    isJoint: boolean;
    /** Whoever does it first has done it for everyone. */
    isUpForGrabs: boolean;
    rewardType: 'fixed' | 'weight';
    weight: number | null;
    rewardAmount: number | null;
    rewardCurrency: string | null;
}

/** What changed about a chore from a day. What is left out is as it was the day before; the first leaves nothing out. */
export interface ChoreVersion extends Partial<ChoreTerms> {
    /** The first day it holds. The first version also holds for any day before. */
    from: Day;
    /** Whose turn is first from this day. The rotation is counted from a version that changes it. */
    startsWith?: string | null;
    changedBy: string | null;
    /** ISO 8601. */
    changedAt: string;
}

/** A day a chore is off for everyone on it: nobody has it to do, and it is counted against nobody. */
export interface ChoreSkip {
    day: Day;
    /** The family's day it was entered on. A turn that waits goes to the first one after both. */
    enteredOn: Day;
    reason: string | null;
    skippedBy: string | null;
    /** ISO 8601. */
    skippedAt: string;
}

/** A chore: what is true of it every day, and its versions. `choreOn` says what it is on one day. */
export interface Chore {
    id: string;
    title: string;
    description: string | null;
    /** Days its rule leaves out, and those a pause does. */
    exdates: readonly Day[];
    /** Days a parent has called off, in their order. The turns of a rotation wait for them, as those of `exdates` do not. */
    skips?: readonly ChoreSkip[];
    /** A pause in progress, with what is needed to undo it. */
    pauseState: ChorePauseState | null;
    /** Everyone's time off that reaches it. For each person, the one that counts comes first. */
    timeOff?: readonly ChoreTimeOff[];
    /** Folded into its routine's row in the day list. */
    hideFromDayList: boolean;
    sortOrder: number;
    estimatedDurationSecs: number | null;
    timing: ChoreTiming;
    /** ISO 8601. */
    createdAt: string;
    /** In the order of their days, and never none. */
    versions: readonly ChoreVersion[];
}

/** A chore as it is on one day. It still has its versions, so it can be asked about any other. */
export interface ChoreOnDay extends Chore, ChoreTerms {
    day: Day;
}

/**
 * What one person did about one chore on one day it was due. It is done when `completedAt` is set, marked as not
 * done when `notDone` is, and otherwise cleared: checked off and unchecked again.
 */
export interface ChoreCompletion {
    id: string;
    choreId: string;
    completedBy: string;
    /** Who pressed the button, when that was someone else. */
    markedBy: string | null;
    dateDue: Day;
    /** ISO 8601, or `null` when the chore is not done. */
    completedAt: string | null;
    notDone: boolean;
    allowanceAwarded: boolean;
}

/** Every chore as it is on one day, with what has been done about each. Which of them fall due is `schedule.ts`'s to say. */
export interface ChoreDay {
    day: Day;
    chores: readonly ChoreOnDay[];
    completions: readonly ChoreCompletion[];
}

export interface ChoreCompletionInput {
    choreId: string;
    /** Who the completion belongs to. */
    memberId: string;
    /** The family day the chore is due on. */
    day: Day;
    /** Who is making the change, when that is someone else: a parent checking off a kid's chore. */
    markedBy?: string | null;
    /** Guard an undo against a later checkoff, including one uploaded while this device was offline. */
    undo?: { id: string; at: string };
    /** The exact future due day explicitly confirmed by the recorder. */
    earlyFor?: Day;
}

export type ChoreCompletionResult =
    | { status: 'completed' | 'reopened'; completionId: string; recordedAt?: string }
    /** It was already as asked. */
    | { status: 'unchanged' }
    /** Up for grabs, and someone else has already done it today. */
    | { status: 'claimed'; claimedBy: string };

/** What a routine step does when its time runs out: waits for Done, or moves on by itself. */
export type RoutineOverrunPolicy = 'wait' | 'advance';

/** A named, ordered group of chores, such as a morning routine, run by the countdown as one. */
export interface Routine {
    id: string;
    name: string;
    onStepOverrun: RoutineOverrunPolicy;
    sortOrder: number;
    /** ISO 8601. */
    createdAt: string;
    /** Its chores, in the order they are done. */
    choreIds: readonly string[];
}

/**
 * When a household moment, such as dinner, happened on a day. Chores timed before or after it are worked out from
 * it once it has; until then from the time it usually happens.
 */
export interface RoutineMarkerStatus {
    day: Day;
    markerKey: string;
    /** ISO 8601. */
    startedAt: string | null;
    startedBy: string | null;
    /** ISO 8601. */
    completedAt: string | null;
    completedBy: string | null;
}

export type CountdownRunStatus = 'running' | 'stopped';

/** Why a run ended. `finished` is the queue running out of steps that may be done now; the others stop a run that still had a live step. */
export type CountdownRunStoppedReason = 'user' | 'timeout' | 'day_boundary' | 'finished';

/** One person's countdown on one family day. */
export interface CountdownRun {
    id: string;
    familyMemberId: string;
    day: Day;
    /** `null` for the day's own queue. */
    routineId: string | null;
    status: CountdownRunStatus;
    /** The live step. Kept on a stopped run, so a parent can see where it ended. */
    currentChoreId: string | null;
    /** Steps a routine set to `advance` moved past without their being done. */
    skippedChoreIds: readonly string[];
    /** ISO 8601. */
    startedAt: string;
    /** ISO 8601: when the ring counts from. */
    stepStartedAt: string | null;
    stepExtensionSecs: number;
    stepExtensionCount: number;
    /** ISO 8601: any tap on any device, for a run belongs to no one device. */
    lastInteractionAt: string | null;
    /** ISO 8601. */
    stoppedAt: string | null;
    stoppedReason: CountdownRunStoppedReason | null;
}
