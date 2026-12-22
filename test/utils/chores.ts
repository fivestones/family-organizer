import { choreOn, withEdit, type Chore, type ChoreChanges, type ChoreCompletion, type ChoreOnDay, type ChoreTerms, type ChoreTimeOff, type Day, type Routine, type RoutineMarkerStatus } from '@family-organizer/data';

// Chores, completions, routines and moments as the data layer gives them, for tests of the logic over them.

/** A chore as it has been since it began, with everything about it to read as on a day. `changedFrom` gives one a history. */
export function aChore(overrides: Partial<ChoreOnDay> = {}): ChoreOnDay {
    const terms: ChoreTerms = {
        startDate: '2026-03-01',
        rrule: 'FREQ=DAILY',
        isEnded: false,
        assigneeIds: [],
        rotationType: 'none',
        isJoint: false,
        isUpForGrabs: false,
        rewardType: 'weight',
        weight: null,
        rewardAmount: null,
        rewardCurrency: null,
    };
    const given = Object.entries(overrides).filter(([field, value]) => field in terms && value !== undefined);
    Object.assign(terms, Object.fromEntries(given));
    return {
        id: 'chore-1',
        title: 'Dishes',
        description: null,
        exdates: [],
        pauseState: null,
        hideFromDayList: false,
        sortOrder: 0,
        estimatedDurationSecs: null,
        timing: { mode: 'anytime' },
        createdAt: '2026-03-01T00:00:00.000Z',
        day: terms.startDate,
        ...overrides,
        ...terms,
        versions: [{ ...terms, from: terms.startDate, changedBy: null, changedAt: overrides.createdAt ?? '2026-03-01T00:00:00.000Z' }],
    };
}

/** The chore changed from a day on, as a parent saving the form would change it. */
export function changedFrom(chore: Chore, from: Day, changes: ChoreChanges, changedAt = `${from}T12:00:00.000Z`): ChoreOnDay {
    return choreOn(withEdit(chore, { from, changes, changedBy: 'parent', changedAt }), from);
}

/** `memberId` away from the first day until they are back, with the next in the rotation taking any turns and the rest skipped. */
export function aTimeOff(memberId: string, firstDay: Day, returnDay: Day, overrides: Partial<ChoreTimeOff> = {}): ChoreTimeOff {
    return { id: `${memberId}-${firstDay}`, memberId, firstDay, returnDay, repeatWeeks: null, daysHere: [], lastDay: null, fromAfternoon: false, aDayLater: false, everyChore: true, cover: { kind: 'usual', memberId: null }, owesFrom: null, days: {}, createdAt: `${firstDay}T06:00:00.000Z`, ...overrides };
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
