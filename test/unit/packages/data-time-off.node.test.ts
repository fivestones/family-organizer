import { describe, expect, it } from 'vitest';
import { addDays, assignedWeights, assigneesOn, assignmentOn, dayToDate, doneWhileOff, withTimeOff, withoutTimeOff, xpForDay, type Chore, type Day, type TimeOffChange } from '@family-organizer/data';
import { aChore, aCompletion, aTimeOff, changedFrom } from '../../utils/chores';

// Who does a chore while someone is away: the rules in packages/data/src/chores/turns.ts, and what saving a time off keeps.

const daysFrom = (first: Day, count: number) => Array.from({ length: count }, (_, index) => addDays(first, index));
/** Who a chore falls to, a letter a day: "." where it is nobody's. */
const turns = (chore: Chore, first: Day, count: number) =>
    daysFrom(first, count)
        .map((day) => assigneesOn(chore, dayToDate(day)).join('') || '.')
        .join(' ');
const MONDAY = '2026-11-02';
const [, tuesday, wednesday, thursday, friday] = daysFrom(MONDAY, 5) as [Day, Day, Day, Day, Day];
const next = addDays(MONDAY, 7);

const rotating = (overrides: Partial<Chore> & Record<string, unknown> = {}) => aChore({ startDate: MONDAY, rotationType: 'daily', assigneeIds: ['A', 'B', 'C'], weight: 2, ...overrides });

describe('a day off in a rotation', () => {
    it('is covered by the next person, and every other turn stays where it was', () => {
        const chore = rotating({ timeOff: [aTimeOff('B', tuesday, wednesday)] });
        expect(turns(rotating(), MONDAY, 6)).toBe('A B C A B C');
        expect(turns(chore, MONDAY, 6)).toBe('A C C A B C');
        expect(xpForDay([chore], [], ['A', 'B', 'C'], dayToDate(tuesday))).toMatchObject({ B: { possible: 0 }, C: { possible: 2 } });
    });

    it('gives the same answer whichever day is asked about first', () => {
        const chore = () => rotating({ timeOff: [aTimeOff('B', tuesday, wednesday, { owesFrom: MONDAY })] });
        const all = turns(chore(), MONDAY, 60).split(' ');
        for (const index of [0, 2, 7, 31, 59]) expect(turns(chore(), addDays(MONDAY, index), 1)).toBe(all[index]);
    });

    it('is nobody\'s when everyone is away, and says whose time off to change', () => {
        const chore = rotating({ timeOff: ['A', 'B', 'C'].map((id) => aTimeOff(id, tuesday, thursday)) });
        expect(turns(chore, MONDAY, 5)).toBe('A . . A B');
        expect(assignmentOn(chore, tuesday)).toMatchObject({ people: [], unfilled: { memberId: 'B' } });
        expect(assignmentOn(chore, thursday)).toMatchObject({ people: ['A'], unfilled: null });
    });

    it('passes over the next person when they are away too', () => {
        expect(turns(rotating({ timeOff: [aTimeOff('B', tuesday, wednesday), aTimeOff('C', MONDAY, thursday)] }), MONDAY, 4)).toBe('A A A A');
    });

    it('goes to a named person from outside the rotation, or is skipped', () => {
        const covered = (cover: 'person' | 'none') => rotating({ timeOff: [aTimeOff('B', tuesday, wednesday, { cover: cover === 'person' ? { kind: 'person', memberId: 'Z' } : { kind: 'none' } })] });
        expect(turns(covered('person'), MONDAY, 4)).toBe('A Z C A');
        expect(turns(covered('none'), MONDAY, 4)).toBe('A . C A');
        // Skipping was the choice, so there is nobody to look for.
        expect(assignmentOn(covered('none'), tuesday).unfilled).toBeNull();
    });

    it.each(['weekly', 'monthly'] as const)('in the middle of a %s turn moves that day alone, and the holder comes back to the rest', (rotationType) => {
        const chore = rotating({ rotationType, startDate: '2026-11-01', timeOff: [aTimeOff('A', tuesday, thursday)] });
        expect(turns(chore, '2026-11-01', 6)).toBe('A A B B A A');
        const [second, third] = rotationType === 'weekly' ? ['2026-11-08', '2026-11-15'] : ['2026-12-01', '2027-01-01'];
        expect(turns(chore, second!, 1)).toBe('B');
        expect(turns(chore, third!, 1)).toBe('C');
    });

    it('uses the time off made for the chore itself before one from everything', () => {
        const everything = aTimeOff('B', MONDAY, next, { cover: { kind: 'none' } });
        const one = aTimeOff('B', tuesday, wednesday, { id: 'one', everyChore: false, cover: { kind: 'person', memberId: 'Z' } });
        const chore = rotating({ timeOff: [one, everything] });
        expect(turns(chore, MONDAY, 5)).toBe('A Z C A .');
    });
});

describe('a chore only one person does', () => {
    const cat = (cover: Parameters<typeof aTimeOff>[3], ...others: ReturnType<typeof aTimeOff>[]) => aChore({ id: 'cat', startDate: MONDAY, assigneeIds: ['P'], weight: 1, timeOff: [aTimeOff('P', tuesday, friday, cover), ...others] });

    it('goes to whoever was asked, with its weight', () => {
        const chore = cat({ cover: { kind: 'usual', memberId: 'G' } });
        expect(turns(chore, MONDAY, 5)).toBe('P G G G P');
        expect(assignedWeights('G', dayToDate(MONDAY), dayToDate(friday), [chore])).toEqual({ cat: 3 });
        expect(assignedWeights('P', dayToDate(MONDAY), dayToDate(friday), [chore])).toEqual({ cat: 2 });
    });

    it('is skipped when nobody was, without asking for anyone', () => {
        const chore = cat({});
        expect(turns(chore, MONDAY, 5)).toBe('P . . . P');
        expect(assignmentOn(chore, tuesday)).toEqual({ people: [], unfilled: null });
    });

    it('follows a stand-in who is away to theirs, and asks for someone where that leads nowhere', () => {
        const asked = { cover: { kind: 'person', memberId: 'G' } } as const;
        expect(turns(cat(asked, aTimeOff('G', wednesday, friday, { cover: { kind: 'usual', memberId: 'H' } })), MONDAY, 5)).toBe('P G H H P');
        // G skips everything of their own while they are away. Nobody meant the cat to go hungry.
        const skipped = cat(asked, aTimeOff('G', wednesday, friday));
        expect(turns(skipped, MONDAY, 5)).toBe('P G . . P');
        expect(assignmentOn(skipped, wednesday).unfilled).toMatchObject({ memberId: 'P' });
        // Two people who name each other.
        const circle = cat(asked, aTimeOff('G', tuesday, friday, { cover: { kind: 'person', memberId: 'P' } }));
        expect(assignmentOn(circle, tuesday)).toMatchObject({ people: [], unfilled: {} });
        // Whoever was named has left the family.
        expect(assignmentOn(cat({ cover: { kind: 'person', memberId: null } }), tuesday).unfilled).toMatchObject({ memberId: 'P' });
    });

    it('is not a rotation for being set to take turns', () => {
        const chore = aChore({ startDate: MONDAY, assigneeIds: ['P'], rotationType: 'daily', timeOff: [aTimeOff('P', tuesday, wednesday)] });
        expect(turns(chore, MONDAY, 3)).toBe('P . P');
        expect(assignmentOn(chore, tuesday).unfilled).toBeNull();
    });
});

it('leaves everyone else their own share of a chore each does, and of one up for grabs', () => {
    const timeOff = [aTimeOff('B', tuesday, thursday), aTimeOff('B', wednesday, friday, { id: 'second' })];
    expect(turns(rotating({ isJoint: true, rotationType: 'none', timeOff }), MONDAY, 5)).toBe('ABC AC AC AC ABC');
    expect(turns(rotating({ isUpForGrabs: true, timeOff }), MONDAY, 5)).toBe('ABC AC AC AC ABC');
    expect(turns(rotating({ rotationType: 'none', timeOff: [aTimeOff('B', tuesday, thursday, { cover: { kind: 'person', memberId: 'Z' } })] }), MONDAY, 3)).toBe('ABC AC AC');
});

describe('turns given back', () => {
    const owes = { owesFrom: MONDAY };

    it('come at the next turn of whoever stood in', () => {
        expect(turns(rotating({ timeOff: [aTimeOff('B', tuesday, wednesday, owes)] }), MONDAY, 6)).toBe('A C B A B C');
    });

    it('are given back one by one, to each who stood in, once they are home', () => {
        //                              A B C A B C A B C A B C A B C
        const chore = rotating({ timeOff: [aTimeOff('B', tuesday, addDays(MONDAY, 5), owes)] });
        expect(turns(chore, MONDAY, 15)).toBe('A C C A C B A B B A B C A B C');
        expect(assignedWeights('B', dayToDate(MONDAY), dayToDate(addDays(MONDAY, 14)), [chore])['chore-1']).toBe(10);
    });

    it('are a whole week for a whole week, and days for days', () => {
        const weekly = (firstDay: Day, returnDay: Day) => rotating({ rotationType: 'weekly', timeOff: [aTimeOff('B', firstDay, returnDay, owes)] });
        const weeks = (chore: Chore) => Array.from({ length: 6 }, (_, week) => turns(chore, addDays(MONDAY, week * 7), 7).replaceAll(' ', '')).join(' ');
        expect(weeks(weekly(next, addDays(next, 7)))).toBe('AAAAAAA CCCCCCC BBBBBBB AAAAAAA BBBBBBB CCCCCCC');
        expect(weeks(weekly(addDays(next, 2), addDays(next, 4)))).toBe('AAAAAAA BBCCBBB BBCCCCC AAAAAAA BBBBBBB CCCCCCC');
    });

    it('do not reach back into days before the time off was entered', () => {
        const chore = rotating({ timeOff: [aTimeOff('B', tuesday, wednesday, { owesFrom: next })] });
        expect(turns(chore, MONDAY, 9)).toBe('A C C A B C A B B');
    });

    it('carry into a change to the chore, and are dropped when either has left it', () => {
        const chore = rotating({ timeOff: [aTimeOff('B', tuesday, wednesday, owes)] });
        // Wednesday is C's, so B gives it back; without C it is A's, the next after them.
        expect(turns(changedFrom(chore, wednesday, { assigneeIds: ['A', 'B', 'C', 'D'] }), MONDAY, 7)).toBe('A C B D A B C');
        expect(turns(changedFrom(chore, wednesday, { assigneeIds: ['A', 'B', 'D'] }), MONDAY, 6)).toBe('A C A B D A');
    });

    it('are none for a day that was skipped or covered from outside the rotation', () => {
        for (const cover of [{ kind: 'none' }, { kind: 'person', memberId: 'Z' }] as const) {
            expect(turns(rotating({ timeOff: [aTimeOff('B', tuesday, wednesday, { ...owes, cover })] }), wednesday, 4)).toBe('C A B C');
        }
    });
});

it('leaves the turns in their order when the chore is changed while someone is away', () => {
    const chore = rotating({ timeOff: [aTimeOff('B', tuesday, next)] });
    // From Friday it is worth more and every other day. Friday is B's turn, which C covers.
    expect(turns(changedFrom(chore, friday, { rrule: 'FREQ=DAILY;INTERVAL=2', startDate: friday }), MONDAY, 11)).toBe('A C C A C . C . A . B');
});

describe('saving a time off', () => {
    const today = '2026-11-06';
    const camp = (overrides: Partial<TimeOffChange> = {}): TimeOffChange => ({ memberId: 'B', firstDay: tuesday, returnDay: next, everyChore: true, coverBy: null, owesTurns: false, jobs: [], ...overrides });
    const bins = aChore({ id: 'bins', startDate: MONDAY, assigneeIds: ['B'], weight: 1 });

    it('leaves days that are over to nobody, and those to come to whoever covers', () => {
        // B's turns are Tuesday the 3rd and Friday the 6th.
        const [pans, own] = withTimeOff([rotating(), bins], camp({ coverBy: 'Z' }), { today, completions: [] });
        expect(turns(pans!, MONDAY, 7)).toBe('A . C A C C A');
        expect(turns(own!, MONDAY, 7)).toBe('B . . . Z Z Z');
        // Asked to, they go to whoever covers as well.
        const [shared, handed] = withTimeOff([rotating(), bins], camp({ coverBy: 'Z', coverPast: true }), { today, completions: [] });
        expect(turns(shared!, MONDAY, 7)).toBe('A C C A C C A');
        expect(turns(handed!, MONDAY, 7)).toBe('B Z Z Z Z Z Z');
    });

    it('keeps every day that was done with whoever did it', () => {
        const chores = [rotating(), bins];
        const completions = [aCompletion('chore-1', 'C', wednesday), aCompletion('bins', 'B', tuesday), aCompletion('bins', 'G', wednesday), aCompletion('bins', 'B', next)];
        const [pans, own] = withTimeOff(chores, camp({ coverBy: 'Z' }), { today, completions });
        expect(turns(pans!, MONDAY, 5)).toBe('A . C A C');
        expect(turns(own!, MONDAY, 8)).toBe('B B G . Z Z Z B');
        // B's own are asked about, and undone when the answer is no. Days outside the dates are not.
        const theirs = doneWhileOff(chores, camp(), { completions });
        expect(theirs).toEqual([completions[1]]);
        expect(turns(withTimeOff(chores, camp({ takeBack: [theirs[0]!.id] }), { today, completions })[1]!, MONDAY, 4)).toBe('B . G .');
    });

    it('keeps what someone did of a chore each does for themselves', () => {
        const tidy = aChore({ id: 'tidy', startDate: MONDAY, assigneeIds: ['A', 'B'], weight: 1 });
        expect(turns(withTimeOff([tidy], camp(), { today, completions: [aCompletion('tidy', 'B', wednesday)] })[0]!, MONDAY, 4)).toBe('AB A AB A');
    });

    it('touches only the chores chosen', () => {
        const [pans, own] = withTimeOff([rotating(), bins], camp({ everyChore: false, jobs: [{ choreId: 'bins', cover: { kind: 'person', memberId: 'Z' } }] }), { today: MONDAY, completions: [] });
        expect(pans).not.toHaveProperty('timeOff');
        expect(turns(own!, MONDAY, 3)).toBe('B Z Z');
    });

    it('changed later, leaves the days already over as they were', () => {
        const before = withTimeOff([rotating(), bins], camp({ id: 'camp', coverBy: 'Z' }), { today: tuesday, completions: [] });
        expect(turns(before[1]!, MONDAY, 5)).toBe('B Z Z Z Z');
        // On Friday, G takes over, and it ends a day sooner.
        const after = withTimeOff(before, camp({ id: 'camp', coverBy: 'G', returnDay: addDays(next, -1) }), { today, completions: [] });
        expect(turns(after[1]!, MONDAY, 7)).toBe('B Z Z Z G G B');
        expect(turns(withoutTimeOff(after, 'camp')[1]!, MONDAY, 7)).toBe('B B B B B B B');
    });

    it('works out a preview without keeping anything of the days that go by the cover', () => {
        const [pans] = withTimeOff([rotating()], camp(), { today: MONDAY, completions: [] });
        expect(pans!.timeOff).toEqual([expect.objectContaining({ memberId: 'B', days: {}, cover: { kind: 'usual', memberId: null } })]);
    });
});
