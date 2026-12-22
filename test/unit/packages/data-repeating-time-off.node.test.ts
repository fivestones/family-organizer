import { describe, expect, it } from 'vitest';
import {
    addDays,
    assignedWeights,
    assigneesOn,
    awayOn,
    backOn,
    dayToDate,
    doneWhileOff,
    hasDayOff,
    isDayOff,
    lastDayOff,
    morningChores,
    overlaps,
    withoutTimeOff,
    withTimeOff,
    type Chore,
    type ChoreTiming,
    type Day,
    type TimeOffChange,
} from '@family-organizer/data';
import { aChore, aCompletion, aTimeOff } from '../../utils/chores';

// Time off that comes round again (packages/data/src/chores/away.ts). Liam is at his dad's every other week, from
// Friday, March 5 until the Friday after. Mia is here from Friday to Sunday every other week, and every Wednesday.

const FRIDAY = '2027-03-05';
const liam = (overrides = {}) => aTimeOff('L', FRIDAY, '2027-03-12', { repeatWeeks: 2, ...overrides });
const mia = (overrides = {}) => aTimeOff('M', FRIDAY, '2027-03-19', { repeatWeeks: 2, daysHere: [FRIDAY, '2027-03-06', '2027-03-07', '2027-03-10', '2027-03-17'], ...overrides });
/** "x" on a day off, "." on any other. */
const pattern = (off: Parameters<typeof isDayOff>[0], first: Day, count: number) => Array.from({ length: count }, (_, index) => (isDayOff(off, addDays(first, index)) ? 'x' : '.')).join('');
const turns = (chore: Chore, first: Day, count: number) => Array.from({ length: count }, (_, index) => assigneesOn(chore, dayToDate(addDays(first, index))).join('') || '.').join('');

describe('the days off', () => {
    it('come round again every so many weeks, from the first day', () => {
        expect(pattern(liam(), '2027-03-03', 32)).toBe('..xxxxxxx.......xxxxxxx.......xx');
        expect(pattern(liam({ repeatWeeks: 3 }), FRIDAY, 28)).toBe('xxxxxxx..............xxxxxxx');
        expect(pattern(liam({ repeatWeeks: 1, returnDay: '2027-03-07' }), FRIDAY, 15)).toBe('xx.....xx.....x');
        // Years on, across every clock change and a leap day, it is still a Friday.
        expect(pattern(liam(), addDays(FRIDAY, 14 * 60 - 1), 9)).toBe('.xxxxxxx.');
    });

    it('stop after the last day', () => {
        const off = liam({ lastDay: '2027-03-20' });
        expect(pattern(off, FRIDAY, 30)).toBe('xxxxxxx.......xx..............');
        expect([lastDayOff(off), lastDayOff(liam()), lastDayOff(aTimeOff('L', FRIDAY, '2027-03-12'))]).toEqual(['2027-03-20', null, '2027-03-11']);
    });

    it('are all but the days here, for someone who visits', () => {
        expect(pattern(mia(), FRIDAY, 28)).toBe('...xx.xxxxxx.x...xx.xxxxxx.x');
    });

    it('are found between two days, however far on', () => {
        expect(hasDayOff(liam(), '2027-03-12', '2027-03-18')).toBe(false);
        expect(hasDayOff(liam(), '2027-03-12', '2027-03-19')).toBe(true);
        expect(hasDayOff(liam(), '2030-01-01', '9999-12-31')).toBe(true);
        expect(hasDayOff(liam({ lastDay: '2027-03-18' }), '2027-03-12', '9999-12-31')).toBe(false);
        expect(hasDayOff(aTimeOff('L', FRIDAY, '2027-03-12'), '2027-03-12', '9999-12-31')).toBe(false);
    });

    it('of two people meet in the first twelve weeks or never', () => {
        const other = liam({ firstDay: '2027-03-12', returnDay: '2027-03-19' });
        expect(overlaps(liam(), other, FRIDAY)).toBe(false);
        expect(overlaps(liam({ repeatWeeks: 3 }), { ...other, repeatWeeks: 4, returnDay: '2027-03-13' }, FRIDAY)).toBe(true);
    });
});

describe('when someone is back', () => {
    it('is the first day that is not off', () => {
        expect(backOn(liam(), '2027-03-08')).toBe('2027-03-12');
        expect(backOn(mia(), '2027-03-11')).toBe('2027-03-17');
        expect(backOn(mia(), FRIDAY)).toBe(FRIDAY);
    });

    it('runs from one time off into the next, and counts only those from everything', () => {
        const saved = (off: ReturnType<typeof aTimeOff>) => ({ ...off, coverBy: null, jobs: [] });
        const holiday = aTimeOff('L', '2027-03-12', '2027-03-15');
        expect(awayOn([saved(liam()), saved(holiday)], 'L', '2027-03-10')).toEqual({ backOn: '2027-03-15' });
        expect(awayOn([saved(liam()), saved({ ...holiday, everyChore: false })], 'L', '2027-03-10')).toEqual({ backOn: '2027-03-12' });
        expect(awayOn([saved(liam())], 'L', '2027-03-12')).toBeNull();
        expect(awayOn([saved(liam())], 'M', '2027-03-10')).toBeNull();
        expect(awayOn([saved(aTimeOff('L', FRIDAY, '2030-03-05'))], 'L', '2027-03-10')).toEqual({ backOn: null });
    });
});

describe('chores', () => {
    const bins = aChore({ startDate: FRIDAY, assigneeIds: ['L'], weight: 1, timeOff: [liam()] });

    it('only they do are skipped every time, with their weight, or go to a stand-in every time', () => {
        expect(turns(bins, FRIDAY, 28)).toBe('.......LLLLLLL.......LLLLLLL');
        expect(assignedWeights('L', dayToDate(FRIDAY), dayToDate('2027-04-01'), [bins])).toEqual({ [bins.id]: 14 });
        expect(turns({ ...bins, timeOff: [liam({ cover: { kind: 'person', memberId: 'J' } })] }, FRIDAY, 21)).toBe('JJJJJJJLLLLLLLJJJJJJJ');
    });

    it('they take turns at go to the next person while they are away, and keep their order', () => {
        const pans = aChore({ startDate: FRIDAY, assigneeIds: ['L', 'J', 'H'], rotationType: 'daily', timeOff: [liam()] });
        expect(turns(pans, FRIDAY, 21)).toBe('JJHJJHJ' + 'JHLJHLJ' + 'HJJHJJH');
        // One that starts the week after they have gone is no different.
        expect(turns({ ...pans, timeOff: [liam({ firstDay: '2027-02-19', returnDay: '2027-02-26' })] }, FRIDAY, 21)).toBe('JJHJJHJ' + 'JHLJHLJ' + 'HJJHJJH');
    });

    it('give back the turns of each week away in the next week here', () => {
        const pans = aChore({ startDate: FRIDAY, assigneeIds: ['L', 'J'], rotationType: 'daily', timeOff: [liam({ owesFrom: FRIDAY })] });
        const all = turns(pans, FRIDAY, 28);
        // J has done four of L's, and L does three of J's before they are away again.
        expect(all.slice(0, 14)).toBe('JJJJJJJ' + 'LLLLLLL');
        expect(turns({ ...pans, timeOff: [...pans.timeOff!] }, addDays(FRIDAY, 13), 1)).toBe('L');
    });
});

describe('an afternoon changeover', () => {
    const at = (id: string, timing: ChoreTiming) => ({ id, timing });
    const by = (id: string, mode: 'before_chore' | 'after_chore', choreId: string, fallbackTime: string | null = null) => at(id, { mode, choreId, event: 'completed', fallbackTime });
    const after = (id: string, markerKey: string) => at(id, { mode: 'after_marker', markerKey, event: 'completed', fallbackTime: null });

    it('counts as the morning what is due by noon, or timed against something that is', () => {
        const mornings = morningChores([
            at('morning', { mode: 'named_window', windowKey: 'morning' }),
            at('evening', { mode: 'named_window', windowKey: 'evening' }),
            at('by eight', { mode: 'before_time', time: '08:00' }),
            at('by six', { mode: 'before_time', time: '18:00' }),
            at('until noon', { mode: 'between_times', startTime: '11:00', endTime: '12:00' }),
            at('until two', { mode: 'between_times', startTime: '10:00', endTime: '14:00' }),
            at('from seven', { mode: 'after_time', time: '07:00' }),
            at('any', { mode: 'anytime' }),
            after('after breakfast', 'breakfast'),
            after('after dinner', 'dinner'),
            by('with morning', 'after_chore', 'morning'),
            by('with that', 'before_chore', 'with morning'),
            by('with evening', 'after_chore', 'evening'),
            by('circle', 'after_chore', 'circle'),
            by('gone', 'after_chore', 'gone away', '07:30'),
        ]);
        expect(Array.from(mornings).sort()).toEqual(['after breakfast', 'by eight', 'gone', 'morning', 'until noon', 'with morning', 'with that']);
    });

    it('leaves the morning of the first day theirs, and the morning they come back someone else\'s', () => {
        const off = liam({ fromAfternoon: true });
        const chore = (aDayLater: boolean) => aChore({ startDate: '2027-02-01', assigneeIds: ['L'], timeOff: [{ ...off, aDayLater }] });
        expect(turns(chore(false), '2027-03-04', 11)).toBe('L.......LLL');
        expect(turns(chore(true), '2027-03-04', 11)).toBe('LL.......LL');
        expect(lastDayOff({ ...off, lastDay: '2027-03-11', aDayLater: true })).toBe('2027-03-12');
    });
});

describe('saving one', () => {
    const bins = aChore({ id: 'bins', startDate: '2027-02-01', assigneeIds: ['L'], weight: 1 });
    const lunch = aChore({ id: 'lunch', startDate: '2027-02-01', assigneeIds: ['L'], weight: 1 });
    const change = (overrides: Partial<TimeOffChange> = {}): TimeOffChange => ({ id: 'dad', memberId: 'L', firstDay: FRIDAY, returnDay: '2027-03-12', repeatWeeks: 2, everyChore: true, coverBy: 'J', owesTurns: false, jobs: [], ...overrides });

    it('keeps only the days over that go otherwise than by the cover, and nothing of the years ahead', () => {
        const [saved] = withTimeOff([bins], change(), { today: '2027-03-22', completions: [aCompletion('bins', 'L', '2027-03-06'), aCompletion('bins', 'H', '2027-03-24')] });
        // Over and not done is nobody's. The 6th was done, and so was a day ahead.
        expect(turns(saved!, FRIDAY, 28)).toBe('.L.....LLLLLLL...JJHJLLLLLLL');
        expect(Object.keys(saved!.timeOff![0]!.days)).toEqual(['2027-03-05', '2027-03-06', '2027-03-07', '2027-03-08', '2027-03-09', '2027-03-10', '2027-03-11', '2027-03-19', '2027-03-20', '2027-03-21', '2027-03-24']);
    });

    it('changed later, leaves the weeks already over as they were', () => {
        const known = { today: FRIDAY, completions: [] };
        const once = withTimeOff([bins], change(), known);
        const [again] = withTimeOff(once, change({ coverBy: null, repeatWeeks: 1, returnDay: '2027-03-07' }), { today: '2027-03-20', completions: [] });
        // J had the first Friday and Saturday, and none of the second.
        expect(turns(again!, FRIDAY, 21)).toBe('JJLLLLL' + '..LLLLL' + 'J.LLLLL');
    });

    it('stopped from a day, keeps every day before it; taken away, keeps none', () => {
        const once = withTimeOff([bins], change(), { today: FRIDAY, completions: [] });
        expect(turns(withoutTimeOff(once, 'dad', '2027-03-20')[0]!, FRIDAY, 28)).toBe('JJJJJJJLLLLLLLJLLLLLLLLLLLLL');
        expect(withoutTimeOff(once, 'dad', FRIDAY)[0]!.timeOff).toEqual([]);
        expect(withoutTimeOff(once, 'dad')[0]!.timeOff).toEqual([]);
    });

    it('goes by the day before for a morning chore when they change over in the afternoon', () => {
        const morning = new Set(['lunch']);
        const done = [aCompletion('lunch', 'L', FRIDAY), aCompletion('bins', 'L', FRIDAY), aCompletion('lunch', 'L', '2027-03-12')];
        const afternoon = change({ fromAfternoon: true });
        const [evening, early] = withTimeOff([bins, lunch], afternoon, { today: FRIDAY, completions: [], morning });
        expect([turns(evening!, FRIDAY, 9), turns(early!, FRIDAY, 9)]).toEqual(['JJJJJJJLL', 'LJJJJJJJL']);
        expect(doneWhileOff([bins, lunch], afternoon, { completions: done, morning }).map(({ choreId, dateDue }) => `${choreId} ${dateDue}`)).toEqual([`bins ${FRIDAY}`, 'lunch 2027-03-12']);
    });
});
