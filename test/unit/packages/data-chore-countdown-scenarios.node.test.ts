import { describe, expect, it } from 'vitest';
import { DEFAULT_COUNTDOWN_SETTINGS, getDefaultScheduleSettings } from '@family-organizer/shared-core';
import { planCountdowns, type CountdownChore, type CountdownPlanInput, type CountdownSlot } from '@family-organizer/data';
import { aChore, aCompletion } from '../../utils/chores';

// The same whole-day scenarios the old shared-core suite holds for the countdown's planner, over the data layer's
// own chores.

const TEST_DATE = new Date('2026-03-31T00:00:00Z');
const SCHEDULE = getDefaultScheduleSettings();

function chore(overrides: Partial<CountdownChore> & Pick<CountdownChore, 'id'>): CountdownChore {
    return {
        id: overrides.id,
        title: overrides.title || overrides.id,
        estimatedDurationSecs: overrides.estimatedDurationSecs ?? 300,
        weight: overrides.weight ?? null,
        sortOrder: overrides.sortOrder ?? 0,
        isJoint: overrides.isJoint ?? false,
        assigneeIds: overrides.assigneeIds ?? ['person-a'],
        timing: overrides.timing ?? { mode: 'before_time', time: '09:00' },
        completedAt: overrides.completedAt ?? null,
        memberCompletions: overrides.memberCompletions ?? {},
    };
}

function input(chores: CountdownChore[], overrides: Partial<Omit<CountdownPlanInput, 'chores' | 'allChores' | 'completions'>> = {}): CountdownPlanInput {
    return {
        chores,
        allChores: chores.map((entry) =>
            aChore({ id: entry.id, title: entry.title, startDate: '2026-03-31', timing: entry.timing, sortOrder: entry.sortOrder ?? 0, weight: entry.weight, isJoint: entry.isJoint, assigneeIds: entry.assigneeIds })
        ),
        // Each person's completion of each chore, as the board holds them.
        completions: chores.flatMap((entry) => Object.entries(entry.memberCompletions).map(([memberId, completedAt]) => aCompletion(entry.id, memberId, '2026-03-31', { completedAt }))),
        markers: overrides.markers || [],
        countdownSettings: overrides.countdownSettings || { ...DEFAULT_COUNTDOWN_SETTINGS, stackBufferSecs: 30 },
        schedule: overrides.schedule || SCHEDULE,
        now: overrides.now || new Date('2026-03-31T07:00:00'),
        date: overrides.date || TEST_DATE,
    };
}

function clock(timestampMs: number) {
    const date = new Date(timestampMs);
    return [date.getHours(), date.getMinutes(), date.getSeconds()]
        .map((part) => String(part).padStart(2, '0'))
        .join(':');
}

function slotLayout(slot: CountdownSlot) {
    return `${slot.choreId} ${clock(slot.countdownStartMs)}-${clock(slot.countdownEndMs)} target ${clock(slot.targetStartMs)}-${clock(slot.targetEndMs)}`;
}

function normalize(result: ReturnType<typeof planCountdowns>) {
    return Object.fromEntries(
        Object.entries(result.timelines)
            .sort(([left], [right]) => left.localeCompare(right))
            .map(([personId, timeline]) => [
                personId,
                { slots: timeline.slots.map(slotLayout) },
            ])
    );
}

const scenarios: Array<{
    name: string;
    buildInput: () => CountdownPlanInput;
    expected: Record<string, { slots: string[] }>;
}> = [
    {
        name: 'packs a three-chore deadline stack right-to-left with buffers',
        buildInput: () =>
            input([
                chore({ id: 'two-minutes', estimatedDurationSecs: 120, sortOrder: 0 }),
                chore({ id: 'three-minutes', estimatedDurationSecs: 180, sortOrder: 1 }),
                chore({ id: 'four-minutes', estimatedDurationSecs: 240, sortOrder: 2 }),
            ]),
        expected: {
            'person-a': {
                slots: [
                    'two-minutes 08:50:00-08:52:00 target 08:50:00-08:52:00',
                    'three-minutes 08:52:30-08:55:30 target 08:52:30-08:55:30',
                    'four-minutes 08:56:00-09:00:00 target 08:56:00-09:00:00',
                ],
            },
        },
    },
    {
        name: 'pulls a packed successor forward from an exact completion timestamp',
        buildInput: () =>
            input(
                [
                    chore({
                        id: 'first',
                        estimatedDurationSecs: 120,
                        sortOrder: 0,
                        timing: { mode: 'after_time', time: '08:00' },
                        memberCompletions: { 'person-a': '2026-03-31T08:01:12' },
                    }),
                    chore({
                        id: 'second',
                        estimatedDurationSecs: 180,
                        sortOrder: 1,
                        timing: { mode: 'after_time', time: '08:00' },
                    }),
                ],
                {
                    countdownSettings: {
                        ...DEFAULT_COUNTDOWN_SETTINGS,
                        stackBufferSecs: 30,
                        afterAnchorDefaultDelaySecs: 0,
                    },
                    now: new Date('2026-03-31T08:02:00'),
                }
            ),
        expected: {
            'person-a': {
                slots: [
                    'first 08:00:00-08:02:00 target 08:00:00-08:02:00',
                    'second 08:01:42-08:04:42 target 08:02:30-08:05:30',
                ],
            },
        },
    },
    {
        name: 'keeps second precision when an after-chore anchor finished before its countdown',
        buildInput: () =>
            input(
                [
                    chore({
                        id: 'anchor',
                        timing: { mode: 'after_time', time: '08:00' },
                        memberCompletions: { 'person-a': '2026-03-31T08:03:45' },
                    }),
                    chore({
                        id: 'dependent',
                        timing: { mode: 'after_chore', choreId: 'anchor', event: 'completed', fallbackTime: null },
                    }),
                ],
                {
                    countdownSettings: {
                        ...DEFAULT_COUNTDOWN_SETTINGS,
                        stackBufferSecs: 15,
                        afterAnchorDefaultDelaySecs: 300,
                    },
                    now: new Date('2026-03-31T08:04:00'),
                }
            ),
        expected: {
            'person-a': {
                slots: [
                    'anchor 08:05:00-08:10:00 target 08:05:00-08:10:00',
                    'dependent 08:08:45-08:13:45 target 08:08:45-08:13:45',
                ],
            },
        },
    },
    {
        name: 'plans an overlapping start-driven and deadline-driven chore without splitting either',
        buildInput: () =>
            input(
                [
                    chore({
                        id: 'start-driven',
                        estimatedDurationSecs: 1200,
                        timing: { mode: 'after_time', time: '07:50' },
                    }),
                    chore({
                        id: 'deadline',
                        estimatedDurationSecs: 600,
                        timing: { mode: 'before_time', time: '08:05' },
                    }),
                ],
                {
                    countdownSettings: {
                        ...DEFAULT_COUNTDOWN_SETTINGS,
                        stackBufferSecs: 30,
                        afterAnchorDefaultDelaySecs: 0,
                    },
                }
            ),
        expected: {
            'person-a': {
                slots: [
                    // Twenty minutes from 07:50 runs straight through the ten-minute
                    // chore due at 08:05. Each keeps its own slot; the runner
                    // forecasts the miss instead of asking which to split.
                    'start-driven 07:50:00-08:10:00 target 07:50:00-08:10:00',
                    'deadline 07:55:00-08:05:00 target 07:55:00-08:05:00',
                ],
            },
        },
    },
    {
        name: 'propagates a joint chore constraint across otherwise independent people',
        buildInput: () =>
            input([
                chore({
                    id: 'joint',
                    estimatedDurationSecs: 600,
                    sortOrder: 0,
                    isJoint: true,
                    assigneeIds: ['person-a', 'person-b'],
                }),
                chore({
                    id: 'person-a-blocker',
                    estimatedDurationSecs: 1200,
                    sortOrder: 1,
                    assigneeIds: ['person-a'],
                }),
            ]),
        expected: {
            'person-a': {
                slots: [
                    'joint 08:29:30-08:39:30 target 08:29:30-08:39:30',
                    'person-a-blocker 08:40:00-09:00:00 target 08:40:00-09:00:00',
                ],
            },
            'person-b': {
                slots: ['joint 08:29:30-08:39:30 target 08:29:30-08:39:30'],
            },
        },
    },
];

describe('chore countdown golden scenarios', () => {
    it.each(scenarios)('$name', ({ buildInput, expected }) => {
        expect(normalize(planCountdowns(buildInput()))).toEqual(expected);
    });
});
