import { describe, expect, it } from 'vitest';
import { assigneesOn, isDoneBy, sortForDay, type ChoreCompletion, type FamilyMember } from '@family-organizer/data';
import { groupByPerson } from '@/components/sync/chores/by-person';
import { aChore, aCompletion } from '../../utils/chores';

// The Family view a person at a time, and where a day's done chores go.

const DAY = '2027-03-22';
const date = new Date(`${DAY}T00:00:00Z`);
const FAMILY = ['grace', 'francis', 'baby'].map((id) => ({ id, name: id })) as FamilyMember[];

const jobs = [
    aChore({ id: 'porridge', assigneeIds: ['francis'] }),
    aChore({ id: 'table', assigneeIds: ['grace', 'francis'], isJoint: true }),
    aChore({ id: 'hens', assigneeIds: ['francis'] }),
    aChore({ id: 'car', assigneeIds: ['grace', 'francis'], isUpForGrabs: true }),
    aChore({ id: 'windows', assigneeIds: ['grace', 'francis'], isUpForGrabs: true }),
];
const completions: ChoreCompletion[] = [
    aCompletion('hens', 'francis', DAY),
    aCompletion('table', 'grace', DAY),
    aCompletion('car', 'grace', DAY),
    // Marked not done, and done on another day: neither is done today.
    aCompletion('porridge', 'francis', DAY, { completedAt: null, notDone: true }),
    aCompletion('windows', 'francis', '2027-03-21'),
];
const day = {
    assignees: (job: (typeof jobs)[number]) => assigneesOn(job, date),
    isUpForGrabs: (job: (typeof jobs)[number]) => job.isUpForGrabs,
    isDone: (job: (typeof jobs)[number], people: string[]) => isDoneBy(job, completions, DAY, people),
};
const group = (firstId?: string | null) =>
    groupByPerson(jobs, FAMILY, day, firstId).map(({ member, open, done }) => [member?.id ?? null, open.map((job) => job.id), done.map((job) => job.id)]);

describe('the Family view by person', () => {
    it('puts each person’s open jobs under them, a shared one under both, and what is up for grabs last', () => {
        expect(group()).toEqual([
            ['grace', [], ['table']],
            ['francis', ['porridge', 'table'], ['hens']],
            [null, ['windows'], ['car']],
        ]);
    });

    it('puts whoever is picked to check off chores first, and leaves everyone else where they were', () => {
        expect(group('francis').map(([id]) => id)).toEqual(['francis', 'grace', null]);
        // Someone with no chore that day has no group to move.
        expect(group('baby').map(([id]) => id)).toEqual(['grace', 'francis', null]);
        expect(group(null)).toEqual(group());
    });
});

describe('a done chore whose time has passed', () => {
    const early = { mode: 'before_time', time: '09:00' } as const;
    const late = aChore({ id: 'late', timing: early, assigneeIds: ['grace', 'francis'], isJoint: true });
    const done = aChore({ id: 'done', timing: early, assigneeIds: ['grace'] });
    const now = aChore({ id: 'now', assigneeIds: ['grace'] });
    const sections = (marks: ChoreCompletion[], people: string[], at = '2027-03-22T18:00:00') =>
        sortForDay([late, done, now], { date, now: new Date(at) }, (chore) => isDoneBy(chore, marks, DAY, chore.id === 'late' ? people : ['grace'])).map(({ chore, timing }) => [chore.id, timing.sectionLabel]);

    it('goes last under Done, never under Late, once everyone in view has done it', () => {
        const marks = [aCompletion('done', 'grace', DAY), aCompletion('late', 'grace', DAY)];
        expect(sections(marks, ['grace', 'francis'])).toEqual([['late', 'Late'], ['now', 'Now'], ['done', 'Done']]);
        expect(sections(marks, ['grace'])).toEqual([['now', 'Now'], ['late', 'Done'], ['done', 'Done']]);
    });

    it('stays where it is while its time lasts, so a row does not move from under a finger', () => {
        expect(sections([aCompletion('done', 'grace', DAY)], ['grace'], '2027-03-22T08:00:00')).toEqual([['late', 'Now'], ['done', 'Now'], ['now', 'Now']]);
    });
});
