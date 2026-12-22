import { describe, expect, it } from 'vitest';
import { withTimeOff, type Chore, type TimeOff, type TimeOffCover } from '@family-organizer/data';
import { choicesOf, coverOf, isIncluded, jobsDuring, jobsOf, movedDays, needsCover, weightMoved, type Choices } from '@/components/sync/chores/time-off-jobs';
import { aChore, aRoutine } from '../../utils/chores';

// What the time-off dialog lists, saves and shows for Peter, away Monday, April 12 to Wednesday, April 14.

const [FIRST, BACK, TODAY] = ['2027-04-12', '2027-04-15', '2027-04-12'];
const daily = (id: string, people: string[], more = {}) => aChore({ id, title: id, startDate: '2027-04-01', assigneeIds: people, weight: 2, ...more });

const chores: Chore[] = [
    daily('pans', ['peter', 'grace', 'lucy'], { rotationType: 'daily' }),
    daily('cat', ['peter'], { weight: 1 }),
    daily('tidy', ['peter', 'grace'], { weight: 1 }),
    daily('teeth', ['peter', 'rose'], { weight: 0, hideFromDayList: true }),
    daily('pajamas', ['peter'], { weight: 0, hideFromDayList: true }),
    daily('table', ['peter', 'rose'], { rotationType: 'daily' }),
    aChore({ id: 'card', title: 'card', startDate: '2027-04-13', rrule: null, assigneeIds: ['peter'], weight: 3 }),
    // None of these is his on those days.
    aChore({ id: 'party', title: 'party', startDate: '2027-04-20', rrule: null, assigneeIds: ['peter'] }),
    daily('bath', ['grace']),
    daily('bins', ['grace', 'peter'], { rotationType: 'monthly' }),
];
const routines = [aRoutine({ id: 'bed', name: 'Bedtime', choreIds: ['teeth', 'pajamas', 'table'] })];
const lines = jobsDuring(chores, routines, 'peter', FIRST, BACK);
const choices = (overrides: Partial<Choices> = {}): Choices => ({ left: new Set(), coverBy: undefined, turns: { kind: 'rotation' }, own: new Map(), ...overrides });
const line = (id: string) => lines.find((each) => each.id === id)!;
const person = (memberId: string): TimeOffCover => ({ kind: 'person', memberId });

it('lists only the jobs he has on those days, with a routine as one line and a step that takes turns among the rotations', () => {
    expect(lines.map(({ id, group, chores: those, coverable }) => [id, group, those.length, coverable.length])).toEqual([
        ['pans', 'rotation', 1, 1],
        ['cat', 'only', 1, 1],
        ['tidy', 'own', 1, 0],
        ['bed', 'routine', 2, 1],
        ['table', 'rotation', 1, 1],
        ['card', 'one-off', 1, 1],
    ]);
});

describe('who covers', () => {
    it('must be chosen, or nobody, for what only he does, and for nothing else', () => {
        expect(lines.filter((each) => needsCover(each, choices())).map(({ id }) => id)).toEqual(['cat', 'card']);
        expect(lines.some((each) => needsCover(each, choices({ coverBy: null })))).toBe(false);
        expect(lines.filter((each) => needsCover(each, choices({ left: new Set(['card']), own: new Map([['cat', person('rose')]]) })))).toEqual([]);
    });

    it('with everything chosen, is said only of the chores covered in some other way', () => {
        expect(jobsOf(lines, choices({ coverBy: null }))).toEqual([]);
        // Someone covers what only he does. His pajamas are not among it.
        expect(jobsOf(lines, choices({ coverBy: 'grace' }))).toEqual([{ choreId: 'pajamas', cover: { kind: 'none' } }]);
        expect(jobsOf(lines, choices({ coverBy: 'grace', turns: person('lucy'), own: new Map([['cat', person('rose')], ['card', person('grace')], ['pajamas', person('grace')]]) }))).toEqual([
            { choreId: 'pans', cover: person('lucy') },
            { choreId: 'cat', cover: person('rose') },
            { choreId: 'table', cover: person('lucy') },
        ]);
    });

    it('with some left out, is said of each chore chosen', () => {
        const some = choices({ left: new Set(['pans', 'table', 'teeth', 'pajamas', 'card']), coverBy: 'grace' });
        expect(lines.filter((each) => isIncluded(each, some)).map(({ id }) => id)).toEqual(['cat', 'tidy']);
        expect(jobsOf(lines, some)).toEqual([
            { choreId: 'cat', cover: { kind: 'usual', memberId: 'grace' } },
            { choreId: 'tidy', cover: { kind: 'none' } },
        ]);
    });

    it('comes back as it was saved', () => {
        const base = { id: 'trip', memberId: 'peter', firstDay: FIRST, returnDay: BACK, owesFrom: null, createdAt: null };
        const all: TimeOff = { ...base, everyChore: true, coverBy: 'grace', jobs: [{ choreId: 'pajamas', cover: { kind: 'none' } }, { choreId: 'pans', cover: person('lucy') }] };
        expect(choicesOf(all, chores, lines).left.size).toBe(0);
        expect(jobsOf(lines, choicesOf(all, chores, lines))).toEqual([
            { choreId: 'pans', cover: person('lucy') },
            { choreId: 'pajamas', cover: { kind: 'none' } },
        ]);
        const some: TimeOff = { ...base, everyChore: false, coverBy: null, jobs: [{ choreId: 'cat', cover: { kind: 'usual', memberId: null } }] };
        const again = choicesOf(some, chores, lines);
        expect(lines.filter((each) => isIncluded(each, again)).map(({ id }) => id)).toEqual(['cat']);
        expect(coverOf(line('cat'), again)).toEqual({ kind: 'usual', memberId: null });
        expect(jobsOf(lines, again)).toEqual(some.jobs);
    });
});

it('takes a cover that all the turns share as the choice for the turns, which can then be changed for them all', () => {
    const saved = (jobs: TimeOff['jobs'], everyChore = false): TimeOff => ({ id: 'trip', memberId: 'peter', firstDay: FIRST, returnDay: BACK, everyChore, coverBy: null, owesFrom: null, createdAt: null, jobs });
    const reopened = (entry: TimeOff) => choicesOf(entry, chores, lines);
    const onlyPans = saved([{ choreId: 'pans', cover: { kind: 'rotation' } }]);
    expect(reopened(onlyPans).own.size).toBe(0);
    expect(jobsOf(lines, { ...reopened(onlyPans), turns: person('grace') })).toEqual([{ choreId: 'pans', cover: person('grace') }]);

    const both = saved([{ choreId: 'pans', cover: person('lucy') }, { choreId: 'table', cover: person('lucy') }], true);
    expect(reopened(both)).toMatchObject({ turns: person('lucy') });
    expect(jobsOf(lines, reopened(both))).toEqual(both.jobs);
    expect(jobsOf(lines, { ...reopened(both), turns: { kind: 'rotation' } })).toEqual([]);

    // Lucy has only the pans here, so the table still goes to the next in the rotation.
    const one = saved([{ choreId: 'pans', cover: person('lucy') }], true);
    expect(reopened(one)).toMatchObject({ turns: { kind: 'rotation' } });
    expect(jobsOf(lines, reopened(one))).toEqual(one.jobs);
});

describe('what changes', () => {
    const save = (picked: Choices) => withTimeOff(chores, { memberId: 'peter', firstDay: FIRST, returnDay: BACK, everyChore: picked.left.size === 0, coverBy: picked.coverBy ?? null, owesTurns: false, jobs: jobsOf(lines, picked) }, { today: TODAY, completions: [] });

    it('is one list a day: who takes what, and what is skipped, with a routine\'s steps counted', () => {
        // April 12 is day 11 of the pans, counted from 0: Lucy's. Peter's turn is the day after.
        const days = movedDays(chores, save(choices({ coverBy: 'grace' })), routines, FIRST, '2027-04-14');
        expect(days.map(({ day }) => day)).toEqual(['2027-04-12', '2027-04-13', '2027-04-14']);
        expect(days[0]!.moved.map(({ id, before, after }) => [id, before.join(), after.join()])).toEqual([['cat', 'peter', 'grace']]);
        expect(days[1]!.moved.map(({ id, before, after }) => [id, before.join(), after.join()])).toEqual([
            ['pans', 'peter', 'grace'],
            ['cat', 'peter', 'grace'],
            ['table', 'peter', 'rose'],
            ['card', 'peter', 'grace'],
        ]);
        expect(days[1]!.skipped).toEqual([
            { id: 'tidy', title: 'tidy', steps: 0 },
            { id: 'bed', title: 'Bedtime', steps: 2 },
        ]);
    });

    it('names a job with no one free, once Rose is away as well', () => {
        const both = withTimeOff(save(choices({ coverBy: null })), { id: 'rose', memberId: 'rose', firstDay: FIRST, returnDay: BACK, everyChore: true, coverBy: null, owesTurns: false, jobs: [] }, { today: TODAY, completions: [] });
        expect(movedDays(save(choices({ coverBy: null })), both, routines, '2027-04-13', '2027-04-13')[0]!.unfilled).toEqual([{ id: 'table', title: 'table' }]);
    });

    it('is worth weight to each person it moves work to or from', () => {
        // Peter: 3 of the cat, 3 of his tidying, the card, one turn of the pans and one of the table.
        expect(Object.fromEntries(weightMoved(chores, save(choices({ coverBy: 'grace' })), FIRST, '2027-04-14'))).toEqual({ peter: -13, grace: 8, rose: 2 });
    });
});
