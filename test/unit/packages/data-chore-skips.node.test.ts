import { describe, expect, it } from 'vitest';
import {
    addDays,
    assignedWeights,
    assigneesOn,
    canPutBack,
    choreOn,
    dayKey,
    dayToDate,
    lastOccurrence,
    movedTurn,
    nextOccurrence,
    skippableOn,
    skippedOn,
    turnOn,
    withSkip,
    xpForDay,
    type Chore,
    type Day,
} from '@family-organizer/data';
import { aChore, aCompletion, aTimeOff, changedFrom } from '../../utils/chores';

// "Not today": a chore called off for a day, and the turn that waits for whoever missed it (packages/data/src/chores/turns.ts).

const daysFrom = (first: Day, count: number) => Array.from({ length: count }, (_, index) => addDays(first, index));
/** Who a chore falls to, a letter a day: "." where it is nobody's. */
const turns = (chore: Chore, first: Day, count: number) =>
    daysFrom(first, count)
        .map((day) => assigneesOn(chore, dayToDate(day)).join('') || '.')
        .join(' ');

const MONDAY = '2026-11-02';
const day = (number: number) => addDays(MONDAY, number - 1);
const inTurn = (overrides: Partial<Chore> & Record<string, unknown> = {}) => aChore({ startDate: MONDAY, rotationType: 'daily', assigneeIds: ['A', 'B', 'C'], weight: 2, ...overrides });
const skip = (chore: Chore, on: number, entered = on): Chore => withSkip(chore, day(on), { enteredOn: day(entered) });
const week = (chore: Chore, number: number, entered?: number) => daysFrom(day(number), 7).reduce((all, each) => withSkip(all, each, { enteredOn: entered ? day(entered) : each }), chore);

describe('a chore called off for a day', () => {
    it('is off for everyone on it that day, and is due again the next', () => {
        const chore = skip(aChore({ startDate: MONDAY, assigneeIds: ['A', 'B'], isJoint: true, weight: 3 }), 2);
        expect(turns(chore, MONDAY, 3)).toBe('AB . AB');
        expect(xpForDay([chore], [], ['A', 'B'], dayToDate(day(2)))).toMatchObject({ A: { possible: 0 }, B: { possible: 0 } });
        expect(dayKey(nextOccurrence(chore, dayToDate(day(2)), true)!)).toBe(day(3));
        expect(assignedWeights('A', dayToDate(day(1)), dayToDate(day(3)), [chore])).toEqual({ [chore.id]: 6 });
    });

    it('can be the last there is of it, or all of it', () => {
        const thrice = skip(aChore({ startDate: MONDAY, rrule: 'FREQ=DAILY;COUNT=3', assigneeIds: ['A'] }), 3);
        expect(dayKey(lastOccurrence(thrice)!)).toBe(day(2));
        const once = skip(aChore({ startDate: MONDAY, rrule: null, assigneeIds: ['A'] }), 1);
        expect(lastOccurrence(once)).toBeNull();
        expect(nextOccurrence(once, dayToDate(MONDAY), true)).toBeNull();
        expect(turns(once, MONDAY, 2)).toBe('. .');
    });

    it('is offered only while it is due and nobody has checked it off', () => {
        const [open, done, undone, off, elsewhere] = ['open', 'done', 'undone', 'off', 'elsewhere'].map((id) => aChore({ id, startDate: MONDAY, assigneeIds: ['A', 'B'], isJoint: true }));
        const chores = [open!, done!, undone!, skip(off!, 2), { ...elsewhere!, ...aChore({ id: 'elsewhere', startDate: MONDAY, rrule: 'FREQ=WEEKLY' }) }];
        const completions = [aCompletion('done', 'A', day(2)), aCompletion('undone', 'A', day(2), { completedAt: null }), aCompletion('open', 'A', day(1))];
        expect(skippableOn(chores, completions, day(2)).map((chore) => chore.id)).toEqual(['open', 'undone']);
        expect(skippedOn(chores, day(2)).map((chore) => chore.id)).toEqual(['off']);
        // The rule has since moved off that day, so there is nothing called off to show.
        expect(skippedOn([changedFrom(skip(off!, 2), MONDAY, { rrule: 'FREQ=WEEKLY', startDate: MONDAY })], day(2))).toEqual([]);
    });
});

describe('the turn of whoever is skipped', () => {
    it('waits for the next day when it is skipped on the day', () => {
        expect(turns(inTurn(), MONDAY, 6)).toBe('A B C A B C');
        expect(turns(skip(inTurn(), 2), MONDAY, 6)).toBe('A . B C A B');
        expect(movedTurn(skip(inTurn(), 2), day(2))).toEqual({ holder: 'B', to: day(3) });
        expect(turnOn(skip(inTurn(), 2), day(2))).toBe('B');
    });

    it('waits until after the day it was entered, so that no day already past changes hands', () => {
        expect(turns(skip(inTurn(), 2, 4), MONDAY, 7)).toBe('A . C A B B C');
        expect(movedTurn(skip(inTurn(), 2, 4), day(2))).toEqual({ holder: 'B', to: day(5) });
        // Called off ahead of time, only what comes after the day itself moves.
        expect(turns(skip(inTurn(), 4, 1), MONDAY, 7)).toBe('A B C . A B C');
    });

    it('waits on when the day it waits for is called off too', () => {
        expect(turns(skip(skip(inTurn(), 2), 3), MONDAY, 7)).toBe('A . . B C A B');
        // Two called off late wait in their order.
        expect(turns(skip(skip(inTurn(), 2, 4), 3, 4), MONDAY, 9)).toBe('A . . A B C B C A');
    });

    it('is moved by a day off for that person in no way: only that day changes', () => {
        expect(turns(inTurn({ timeOff: [aTimeOff('B', day(2), day(3))] }), MONDAY, 6)).toBe('A C C A B C');
    });

    it('is theirs and not the stand-in\'s when they are away', () => {
        const away = inTurn({ timeOff: [aTimeOff('B', day(2), day(3))] });
        expect(turns(skip(away, 2), MONDAY, 6)).toBe('A . B C A B');
        // Nobody stood in on a day that was called off, so no turn is owed for it.
        const owing = inTurn({ timeOff: [aTimeOff('B', day(2), day(3), { owesFrom: MONDAY })] });
        expect(turns(owing, MONDAY, 9)).toBe('A C B A B C A B C');
        expect(turns(skip(owing, 2), MONDAY, 6)).toBe('A . B C A B');
        // Still away when it comes, it is covered as any turn of theirs is.
        expect(turns(skip(inTurn({ timeOff: [aTimeOff('B', day(2), day(4))] }), 2), MONDAY, 6)).toBe('A . C C A B');
    });

    it('in a weekly rotation waits only once the whole week is called off', () => {
        const weekly = inTurn({ rotationType: 'weekly' });
        expect(turns(skip(weekly, 9), day(8), 14)).toBe('B . B B B B B C C C C C C C');
        expect(movedTurn(skip(weekly, 9), day(9))).toBeNull();
        const off = week(weekly, 8);
        expect(turns(off, day(8), 21)).toBe('. . . . . . . B B B B B B B C C C C C C C');
        for (const each of daysFrom(day(8), 7)) expect(movedTurn(off, each)).toEqual({ holder: 'B', to: day(15) });
        // Entered in the middle of the week after, which stays with whoever has begun it.
        expect(turns(week(weekly, 8, 17), day(8), 28)).toBe('. . . . . . . C C C C C C C B B B B B B B A A A A A A A');
    });

    it('in a monthly rotation goes to the month after', () => {
        const monthly = inTurn({ startDate: '2026-11-07', rrule: 'FREQ=WEEKLY', rotationType: 'monthly' });
        const saturdays = ['2026-12-05', '2026-12-12', '2026-12-19', '2026-12-26'];
        const all = saturdays.reduce((chore: Chore, each) => withSkip(chore, each, { enteredOn: each }), monthly);
        const on = (chore: Chore, each: Day) => assigneesOn(chore, dayToDate(each)).join('');
        expect(['2026-12-05', '2027-01-02', '2027-02-06'].map((each) => on(monthly, each))).toEqual(['B', 'C', 'A']);
        expect(['2026-12-05', '2027-01-02', '2027-01-09', '2027-02-06'].map((each) => on(all, each))).toEqual(['', 'B', 'B', 'C']);
        expect(on(withSkip(monthly, '2026-12-05', { enteredOn: '2026-12-05' }), '2027-01-02')).toBe('C');
    });

    it('is found however far off the chore comes round again', () => {
        const yearly = withSkip(inTurn({ rrule: 'FREQ=YEARLY', rotationType: 'daily' }), MONDAY, { enteredOn: MONDAY });
        expect(movedTurn(yearly, MONDAY)).toEqual({ holder: 'A', to: '2027-11-02' });
        const over = withSkip(inTurn({ rrule: 'FREQ=DAILY;COUNT=2' }), day(2), { enteredOn: day(2) });
        expect(movedTurn(over, day(2))).toEqual({ holder: 'B', to: null });
        expect(canPutBack(over, day(2), day(30))).toBe(true);
    });

    it('comes along when the chore is changed, while they are still on it', () => {
        const off = skip(inTurn(), 2);
        expect(turns(changedFrom(off, day(3), { weight: 9 }), MONDAY, 6)).toBe('A . B C A B');
        // Begun again on the day it waits for: the turn that waits, and then the one that would have been next.
        expect(turns(changedFrom(off, day(3), { assigneeIds: ['A', 'B', 'C', 'D'] }), MONDAY, 8)).toBe('A . B C D A B C');
        expect(turns(changedFrom(off, day(4), { assigneeIds: ['A', 'B', 'C', 'D'] }), MONDAY, 8)).toBe('A . B C D A B C');
        expect(turns(changedFrom(off, day(3), { assigneeIds: ['A', 'C'] }), MONDAY, 6)).toBe('A . C A C A');
        // Changed from the very day that is called off.
        expect(turns(changedFrom(off, day(2), { assigneeIds: ['A', 'B', 'C', 'D'] }), MONDAY, 8)).toBe('A . B C D A B C');
        // In the middle of the week that waited, which goes on with whoever has it.
        const weekly = changedFrom(week(inTurn({ rotationType: 'weekly' }), 8), day(17), { assigneeIds: ['A', 'B', 'C', 'D'] });
        expect(turns(weekly, day(15), 9)).toBe('B B B B B B B C C');
    });

    it('gives the same answer whichever day is asked about first', () => {
        const chore = () => skip(skip(inTurn(), 2, 4), 40);
        const all = turns(chore(), MONDAY, 80).split(' ');
        for (const index of [0, 1, 4, 39, 41, 79]) expect(turns(chore(), day(index + 1), 1)).toBe(all[index]);
    });
});

describe('putting a day back', () => {
    it('is offered until the turn that waited has come', () => {
        const off = skip(inTurn(), 2);
        expect(canPutBack(off, day(2), day(2))).toBe(true);
        expect(canPutBack(off, day(2), day(3))).toBe(false);
        expect(canPutBack(off, day(1), day(1))).toBe(false);
        const late = skip(inTurn(), 2, 4);
        expect([4, 5].map((today) => canPutBack(late, day(2), day(today)))).toEqual([true, false]);
    });

    it('is always offered where no turn waits', () => {
        expect(canPutBack(skip(aChore({ startDate: MONDAY, assigneeIds: ['A'] }), 2), day(2), day(90))).toBe(true);
        expect(canPutBack(skip(inTurn({ rotationType: 'weekly' }), 2), day(2), day(90))).toBe(true);
    });
});

describe('whatever is called off and put back, and when', () => {
    /** The same numbers each time, from 0 up to 1. */
    const sequence = (seed: number) => () => {
        seed = (seed * 1664525 + 1013904223) % 4294967296;
        return seed / 4294967296;
    };

    it.each(['daily', 'weekly', 'monthly'] as const)('no %s turn of today or before changes hands, and every turn stays in the order it was in', (rotationType) => {
        for (let seed = 1; seed <= 40; seed += 1) {
            const random = sequence(seed);
            const pick = (from: number, to: number) => from + Math.floor(random() * (to - from + 1));
            const people = ['A', 'B', 'C', 'D'].slice(0, pick(2, 4));
            const rrule = pick(0, 1) ? 'FREQ=DAILY' : 'FREQ=WEEKLY;BYDAY=MO,WE,SA';
            let chore: Chore = inTurn({ assigneeIds: people, rotationType, rrule });
            const holders = (from: number, to: number) => daysFrom(day(from), to - from + 1).map((each) => turnOn(chore, each) ?? '.');
            for (let today = 1; today <= 75; today += pick(1, 3)) {
                const before = holders(1, today).join('');
                const was = chore;
                const last = today + 6;
                const on = pick(Math.max(1, today - 9), last);
                const called = chore.skips?.some((each) => each.day === day(on));
                if (called) {
                    if (!canPutBack(chore, day(on), day(today))) continue;
                    chore = { ...chore, skips: chore.skips!.filter((each) => each.day !== day(on)) };
                } else {
                    // As often as not a whole week, so that weekly and monthly turns wait too.
                    const length = pick(0, 1) ? pick(1, 31) : 1;
                    // One that is off already is not offered again, and keeps the day it was entered.
                    for (let each = on; each < on + length; each += 1) if (!chore.skips?.some((off) => off.day === day(each))) chore = skip(chore, each, today);
                }
                expect(holders(1, today).join(''), `seed ${seed}, day ${today}, ${called ? 'put back' : 'called off'} ${on}`).toBe(before);
                // Asked about without anything worked out before.
                const fresh: Chore = { ...was, skips: chore.skips, versions: [...chore.versions] };
                expect(daysFrom(day(1), today + 40).map((each) => turnOn(fresh, each) ?? '.')).toEqual(holders(1, today + 40));
            }
            // Over the whole of it, nobody has done more than one turn more than anyone else.
            const done = new Map(people.map((person) => [person, 0]));
            let current = '';
            for (const each of daysFrom(MONDAY, 400)) {
                const holder = turnOn(chore, each);
                const [doing] = assigneesOn(chore, dayToDate(each));
                if (!holder || !doing) continue;
                const block = rotationType === 'daily' ? each : rotationType === 'monthly' ? each.slice(0, 7) : String(Math.floor((dayToDate(each).getTime() - dayToDate(MONDAY).getTime()) / 604800000));
                if (block === current) continue;
                current = block;
                done.set(doing, done.get(doing)! + 1);
            }
            const counts = Array.from(done.values());
            expect(Math.max(...counts) - Math.min(...counts), `seed ${seed}: ${counts.join(' ')}`).toBeLessThanOrEqual(1);
        }
    });
});

it('says what a chore is on a day it is called off as on any other', () => {
    expect(choreOn(skip(inTurn({ weight: 4 }), 2), day(2))).toMatchObject({ weight: 4, day: day(2) });
});
