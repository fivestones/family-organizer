import { describe, expect, it } from 'vitest';
import { getDefaultScheduleSettings } from '@family-organizer/shared-core';
import {
    EVERY_DAY,
    SCHOOL_DAYS,
    WEEKEND_DAYS,
    buildWeekdayRrule,
    createChoreStep,
    createRoutineEditorState,
    createTypedStep,
    describeDays,
    describeTimeWindow,
    moveStep,
    sumRoutineDurationSecs,
    toRoutineDraft,
} from '@/components/sync/routines/routine-draft';
import { aChore, aRoutine } from '../../utils/chores';

// The same cases as the old routine editor's draft, over the data layer's own chores and routines.

const CHORES = [
    aChore({ id: 'dishes', title: 'Dishes', assigneeIds: ['kid-a'] }),
    aChore({ id: 'teeth', title: 'Brush teeth', assigneeIds: ['kid-a', 'kid-b'], hideFromDayList: true }),
];

const ROUTINE = aRoutine({ id: 'morning', name: 'Morning', onStepOverrun: 'advance', choreIds: ['teeth', 'dishes', 'deleted-chore'] });

describe('routine editor draft', () => {
    describe('opening', () => {
        it('starts a blank routine for nobody yet, every day, at any time, waiting at zero', () => {
            const state = createRoutineEditorState(null, CHORES);
            expect(state).toMatchObject({ id: null, name: '', onStepOverrun: 'wait', steps: [], assigneeIds: [], days: EVERY_DAY, timeWindow: null });
        });

        it('loads an existing routine’s steps in order with each chore’s visibility', () => {
            const state = createRoutineEditorState(ROUTINE, CHORES);

            expect(state).toMatchObject({ id: 'morning', name: 'Morning', onStepOverrun: 'advance' });
            // A step whose chore has been deleted is dropped rather than shown blank.
            expect(state.steps.map((step) => [step.choreId, step.title, step.showInDayList])).toEqual([
                ['teeth', 'Brush teeth', false],
                ['dishes', 'Dishes', true],
            ]);
            // New steps default to the people the routine already involves.
            expect(state.assigneeIds.sort()).toEqual(['kid-a', 'kid-b']);
        });
    });

    describe('the two ways to add a step', () => {
        it('folds a typed step into the routine by default', () => {
            expect(createTypedStep('Take vitamins', '')).toMatchObject({ choreId: null, showInDayList: false });
        });

        it('leaves an existing chore wherever it already shows', () => {
            expect(createChoreStep(CHORES[0]!)).toMatchObject({ choreId: 'dishes', title: 'Dishes', showInDayList: true });
            expect(createChoreStep(CHORES[1]!)).toMatchObject({ choreId: 'teeth', showInDayList: false });
        });

        it('gives every step its own key', () => {
            expect(createTypedStep('a', '').key).not.toBe(createTypedStep('b', '').key);
        });
    });

    describe('reordering', () => {
        const steps = [createTypedStep('one', ''), createTypedStep('two', ''), createTypedStep('three', '')];
        const titles = (list: typeof steps) => list.map((step) => step.title);

        it('moves a step up or down', () => {
            expect(titles(moveStep(steps, 1, -1))).toEqual(['two', 'one', 'three']);
            expect(titles(moveStep(steps, 1, 1))).toEqual(['one', 'three', 'two']);
        });

        it('leaves the ends where they are', () => {
            expect(moveStep(steps, 0, -1)).toBe(steps);
            expect(moveStep(steps, 2, 1)).toBe(steps);
        });
    });

    describe('days', () => {
        it('builds a daily rule for every day and a weekly rule otherwise', () => {
            expect(buildWeekdayRrule(EVERY_DAY)).toBe('RRULE:FREQ=DAILY');
            expect(buildWeekdayRrule(SCHOOL_DAYS)).toBe('RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR');
            // Days are written in week order however they were picked.
            expect(buildWeekdayRrule(['SU', 'WE', 'MO'])).toBe('RRULE:FREQ=WEEKLY;BYDAY=MO,WE,SU');
            expect(buildWeekdayRrule([])).toBeNull();
        });

        it('describes the days in words', () => {
            expect(describeDays(EVERY_DAY)).toBe('every day');
            expect(describeDays(SCHOOL_DAYS)).toBe('on weekdays');
            expect(describeDays(WEEKEND_DAYS)).toBe('on weekends');
            expect(describeDays(['MO', 'WE'])).toBe('on Mon, Wed');
        });
    });

    describe('time of day', () => {
        it('says when a window runs, and what the countdown does with it', () => {
            expect(describeTimeWindow('morning', getDefaultScheduleSettings())).toBe(
                '7:00 AM to 11:00 AM. The countdown can start these steps sooner, and warns when they would finish after 11:00 AM.',
            );
        });

        it('goes by the household’s own hours', () => {
            const schedule = getDefaultScheduleSettings();
            const windows = schedule.timeBuckets.map((window) => (window.key === 'morning' ? { ...window, startMinute: 390, endMinute: 495 } : window));
            expect(describeTimeWindow('morning', { ...schedule, timeBuckets: windows })).toMatch(/^6:30 AM to 8:15 AM\./);
        });

        it('is saved as the named window, or as any time', () => {
            const state = createRoutineEditorState(null, CHORES);
            expect(toRoutineDraft(state).newStepTiming).toEqual({ mode: 'anytime' });
            expect(toRoutineDraft({ ...state, timeWindow: 'morning' }).newStepTiming).toEqual({ mode: 'named_window', windowKey: 'morning' });
        });
    });

    describe('saving', () => {
        it('turns the editor state into a draft the mutations understand', () => {
            const state = createRoutineEditorState(ROUTINE, CHORES);
            state.steps.push(createTypedStep('Pack bag', '2.5'), createTypedStep('Shoes on', ' '));
            state.days = SCHOOL_DAYS;

            const draft = toRoutineDraft(state);
            expect(draft).toMatchObject({
                id: 'morning',
                name: 'Morning',
                onStepOverrun: 'advance',
                newStepRrule: 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
            });
            expect(draft.steps).toEqual([
                { choreId: 'teeth', title: 'Brush teeth', durationMins: null, hideFromDayList: true },
                { choreId: 'dishes', title: 'Dishes', durationMins: null, hideFromDayList: false },
                { choreId: null, title: 'Pack bag', durationMins: 2.5, hideFromDayList: true },
                { choreId: null, title: 'Shoes on', durationMins: null, hideFromDayList: true },
            ]);
        });

        it('passes an unreadable time through as zero for validation to reject', () => {
            const state = createRoutineEditorState(null, CHORES);
            state.steps.push(createTypedStep('Pack bag', 'soon'));
            expect(toRoutineDraft(state).steps[0]?.durationMins).toBe(0);
        });
    });

    it('totals a routine’s timed steps', () => {
        expect(
            sumRoutineDurationSecs([{ estimatedDurationSecs: 120 }, { weight: 3 }, { estimatedDurationSecs: null, weight: null }, {}]),
        ).toBe(300);
    });
});
