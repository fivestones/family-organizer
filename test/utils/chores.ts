import type { Chore, ChoreCompletion, Routine, RoutineMarkerStatus } from '@family-organizer/data';

// Chores, completions, routines and moments as the data layer gives them, for tests of the logic over them.

export function aChore(overrides: Partial<Chore> = {}): Chore {
    return {
        id: 'chore-1',
        title: 'Dishes',
        description: null,
        startDate: '2026-03-01',
        rrule: 'FREQ=DAILY',
        exdates: [],
        pauseState: null,
        rotationType: 'none',
        isJoint: false,
        isUpForGrabs: false,
        hideFromDayList: false,
        sortOrder: 0,
        weight: null,
        rewardType: null,
        rewardAmount: null,
        rewardCurrency: null,
        estimatedDurationSecs: null,
        timing: { mode: 'anytime' },
        createdAt: '2026-03-01T00:00:00.000Z',
        assigneeIds: [],
        ...overrides,
    };
}

let nextCompletion = 1;

/** A completion of `choreId` by `by` on `day`; done at `completedAt` unless that is `null`. */
export function aCompletion(choreId: string, by: string, day: string, overrides: Partial<ChoreCompletion> = {}): ChoreCompletion {
    return {
        id: `completion-${nextCompletion++}`,
        choreId,
        completedBy: by,
        markedBy: null,
        dateDue: day,
        completedAt: `${day}T08:00:00.000Z`,
        notDone: false,
        allowanceAwarded: false,
        ...overrides,
    };
}

export function aRoutine(overrides: Partial<Routine> = {}): Routine {
    return { id: 'routine-1', name: 'Morning', onStepOverrun: 'wait', sortOrder: 0, createdAt: '2026-03-01T00:00:00.000Z', choreIds: [], ...overrides };
}

export function aMarker(day: string, markerKey: string, overrides: Partial<RoutineMarkerStatus> = {}): RoutineMarkerStatus {
    return { day, markerKey, startedAt: null, startedBy: null, completedAt: null, completedBy: null, ...overrides };
}
