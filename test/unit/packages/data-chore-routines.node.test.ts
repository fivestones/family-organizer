import { describe, expect, it } from 'vitest';
import { choresInRoutines, isHiddenFromDayList, nextRoutineSortOrder, sortRoutines, summarizeRoutinesForDay, type ChoreCompletion, type ChoreOnDay } from '@family-organizer/data';
import { aChore, aCompletion, aRoutine, aTimeOff } from '../../utils/chores';

// The same cases the old shared-core suite holds for routines and their row in the day list, over the data layer's
// own chores and routines.

const DATE = new Date('2026-03-31T00:00:00Z');
const DAY = '2026-03-31';
const FAMILY = [
    { id: 'kid-a', name: 'Alex' },
    { id: 'kid-b', name: 'Blair' },
];

const chore = (id: string, overrides: Partial<ChoreOnDay> = {}) => aChore({ id, title: id, startDate: DAY, rrule: null, weight: 2, assigneeIds: ['kid-a'], hideFromDayList: true, ...overrides });
const done = (choreId: string, memberId: string, day = DAY): ChoreCompletion => aCompletion(choreId, memberId, day);
const routine = (name: string, choreIds: string[], sortOrder = 0) => aRoutine({ id: name, name, choreIds, sortOrder });

describe('a routine’s row in the day list', () => {
    it('counts its steps and how many are done', () => {
        const chores = [chore('teeth'), chore('dress'), chore('vitamins')];
        const [summary] = summarizeRoutinesForDay([routine('Morning', ['teeth', 'dress', 'vitamins'])], chores, [done('teeth', 'kid-a')], FAMILY, DATE);
        expect(summary).toMatchObject({ name: 'Morning', completed: 1, total: 3, hiddenCount: 3 });
        expect(summary?.steps.map((step) => [step.title, step.members[0]?.done])).toEqual([
            ['teeth', true],
            ['dress', false],
            ['vitamins', false],
        ]);
    });

    it('carries its own XP, so steps folded away still add up', () => {
        const chores = [chore('teeth', { weight: 2 }), chore('dress', { weight: 3 }), chore('vitamins', { weight: null }), chore('paid', { weight: 5, rewardType: 'fixed' })];
        const [summary] = summarizeRoutinesForDay([routine('Morning', ['teeth', 'dress', 'vitamins', 'paid'])], chores, [done('teeth', 'kid-a')], FAMILY, DATE);
        expect(summary).toMatchObject({ xpEarned: 2, xpPossible: 5 });
    });

    it('keeps its steps in its own order', () => {
        const chores = [chore('vitamins'), chore('teeth'), chore('dress')];
        const [summary] = summarizeRoutinesForDay([routine('Morning', ['teeth', 'dress', 'vitamins'])], chores, [], FAMILY, DATE);
        expect(summary?.steps.map((step) => step.choreId)).toEqual(['teeth', 'dress', 'vitamins']);
    });

    it('counts a shared step once per person, and breaks the tally down by person', () => {
        const both = ['kid-a', 'kid-b'];
        const chores = [chore('teeth', { assigneeIds: both }), chore('dress', { assigneeIds: both })];
        const [summary] = summarizeRoutinesForDay([routine('Morning', ['teeth', 'dress'])], chores, [done('teeth', 'kid-b')], FAMILY, DATE);
        expect(summary).toMatchObject({ completed: 1, total: 4, xpEarned: 2, xpPossible: 8 });
        expect(summary?.members).toEqual([
            { id: 'kid-a', name: 'Alex', completed: 0, total: 2 },
            { id: 'kid-b', name: 'Blair', completed: 1, total: 2 },
        ]);
    });

    it('narrows to one person when the day list shows one', () => {
        const chores = [chore('teeth', { assigneeIds: ['kid-a', 'kid-b'] }), chore('laundry', { assigneeIds: ['kid-b'] })];
        const routines = [routine('Morning', ['teeth', 'laundry'])];
        const completions = [done('teeth', 'kid-b')];
        expect(summarizeRoutinesForDay(routines, chores, completions, FAMILY, DATE, 'kid-a')[0]).toMatchObject({ completed: 0, total: 1, xpEarned: 0, xpPossible: 2 });
        expect(summarizeRoutinesForDay(routines, chores, completions, FAMILY, DATE, 'kid-b')[0]).toMatchObject({ completed: 1, total: 2, xpEarned: 2, xpPossible: 4 });
    });

    it('counts only the people who are home', () => {
        const away = aTimeOff('kid-a', DAY, '2026-04-01');
        const off = (id: string, assigneeIds: string[]) => chore(id, { assigneeIds, timeOff: [away] });
        const chores = [off('teeth', ['kid-a', 'kid-b']), off('pajamas', ['kid-a']), off('story', ['kid-a'])];
        const routines = [routine('Bedtime', ['teeth', 'pajamas']), routine('Just Alex', ['story'])];
        const summaries = summarizeRoutinesForDay(routines, chores, [done('teeth', 'kid-b')], FAMILY, DATE);
        // Alex's own steps go with him, and so does a routine that was only his.
        expect(summaries.map(({ name, completed, total, xpPossible, members }) => ({ name, completed, total, xpPossible, members }))).toEqual([
            { name: 'Bedtime', completed: 1, total: 1, xpPossible: 2, members: [{ id: 'kid-b', name: 'Blair', completed: 1, total: 1 }] },
        ]);
        expect(summarizeRoutinesForDay(routines, chores, [], FAMILY, DATE, 'kid-a')).toEqual([]);
    });

    it('leaves out steps not due, and routines with nothing due', () => {
        const chores = [chore('teeth'), chore('tomorrow', { startDate: '2026-04-01' })];
        const summaries = summarizeRoutinesForDay([routine('Morning', ['teeth', 'tomorrow']), routine('Weekend', ['tomorrow']), routine('Empty', [])], chores, [], FAMILY, DATE);
        expect(summaries.map((summary) => summary.name)).toEqual(['Morning']);
        expect(summaries[0]?.total).toBe(1);
    });

    it('ignores what was done on other days', () => {
        expect(summarizeRoutinesForDay([routine('Morning', ['teeth'])], [chore('teeth')], [done('teeth', 'kid-a', '2026-03-30')], FAMILY, DATE)[0]?.completed).toBe(0);
    });

    it('says how many steps are folded away and which still show', () => {
        const [summary] = summarizeRoutinesForDay([routine('Morning', ['teeth', 'dishes'])], [chore('teeth'), chore('dishes', { hideFromDayList: false })], [], FAMILY, DATE);
        expect(summary?.hiddenCount).toBe(1);
        expect(summary?.steps.map((step) => step.hidden)).toEqual([true, false]);
    });

    it('lists routines in their saved order', () => {
        const summaries = summarizeRoutinesForDay([routine('Bedtime', ['pyjamas'], 1), routine('Morning', ['teeth'], 0)], [chore('teeth'), chore('pyjamas')], [], FAMILY, DATE);
        expect(summaries.map((summary) => summary.name)).toEqual(['Morning', 'Bedtime']);
    });
});

describe('routines', () => {
    it('sort by their place, then by name', () => {
        const sorted = sortRoutines([aRoutine({ id: '1', name: 'morning', sortOrder: 9 }), aRoutine({ id: '2', name: 'Evening', sortOrder: 1 }), aRoutine({ id: '3', name: 'After School', sortOrder: 1 }), aRoutine({ id: '4', name: 'Bedtime', sortOrder: 2 })]);
        expect(sorted.map((entry) => entry.name)).toEqual(['After School', 'Evening', 'Bedtime', 'morning']);
    });

    it('give a new one the next place', () => {
        expect(nextRoutineSortOrder([])).toBe(0);
        expect(nextRoutineSortOrder([aRoutine({ sortOrder: 4 }), aRoutine({ sortOrder: 1 })])).toBe(5);
    });

    it('fold a step away only when it is flagged and still in a routine', () => {
        const inRoutines = choresInRoutines([aRoutine({ choreIds: ['teeth'] })]);
        expect(isHiddenFromDayList(chore('teeth'), inRoutines)).toBe(true);
        expect(isHiddenFromDayList(chore('teeth', { hideFromDayList: false }), inRoutines)).toBe(false);
        expect(isHiddenFromDayList(chore('loose'), inRoutines)).toBe(false);
    });
});
