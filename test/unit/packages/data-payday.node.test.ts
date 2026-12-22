import { beforeEach, describe, expect, it } from 'vitest';
import { memberPeriods, suggestedPayday, upcomingCycles, type AllowanceTerms } from '@family-organizer/data/chores/payday';
import { baseOf } from '@family-organizer/data/chores/settlement';
import { describeBaseSplit } from '@/lib/money';

const monday = { ...suggestedPayday('2026-11-08'), id: 'family', version: 1, effectiveFrom: '2026-11-02', createdAt: '', createdBy: null };
const own: AllowanceTerms = {
    id: 'own',
    version: 1,
    memberId: 'A',
    amount: 35,
    unit: 'NPR',
    schedule: { rrule: 'FREQ=WEEKLY;INTERVAL=2', startDate: '2026-11-02', delayDays: 0 },
    effectiveFrom: '2026-11-02',
    createdAt: '',
    createdBy: null,
};
it('queues rewards on Monday across ten profiles and respects a personal override and reset', () => {
    expect(upcomingCycles(monday, '2026-11-02', 2).map((c) => c.payableOn)).toEqual(['2026-11-09', '2026-11-16']);
    const versions = { paydays: [monday], terms: [own] };
    for (const id of 'ABCDEFGHIJ')
        expect(memberPeriods(id, versions, [], '2026-11-08', '2026-11-08')[0]?.payableOn).toBe(id === 'A' ? '2026-11-15' : '2026-11-09');
    const reset = { ...own, version: 2, effectiveFrom: '2026-11-09', schedule: null };
    const periods = memberPeriods('A', { ...versions, terms: [own, reset] }, [], '2026-11-02', '2026-11-10');
    expect(periods.map((p) => [p.source, p.review, p.fraction])).toEqual([
        ['own', 'partial', 0.5],
        ['family', null, 1],
    ]);
    expect(baseOf(periods[0]!.baseParts, () => 2).amounts).toEqual({ NPR: 17.5 });
});
it('never counts a settled day twice after moving the anchor', () => {
    const wed = { ...monday, rrule: 'FREQ=WEEKLY;BYDAY=WE', startDate: '2026-11-04', effectiveFrom: '2026-11-04', version: 2 };
    const periods = memberPeriods(
        'A',
        { paydays: [monday, wed], terms: [] },
        [{ periodStart: '2026-11-02', periodEnd: '2026-11-08' }],
        '2026-11-02',
        '2026-11-11'
    );
    expect(periods.map((p) => [p.periodStart, p.periodEnd, p.review])).toEqual([
        ['2026-11-09', '2026-11-10', 'clipped'],
        ['2026-11-11', '2026-11-17', null],
    ]);
});

describe('an allowance that changes partway through a period', () => {
    const cents = () => 2;
    let versions = 0;
    const from = (effectiveFrom: string, amount: number | null, unit: string | null = amount === null ? null : 'GBP'): AllowanceTerms => ({ ...own, id: `v${(versions += 1)}`, version: versions, effectiveFrom, amount, unit, schedule: null });
    const paidOn = (rrule: string, startDate: string) => ({ ...monday, rrule, startDate, effectiveFrom: startDate });
    const periodOf = (payday: typeof monday, terms: AllowanceTerms[], day: string) => {
        const period = memberPeriods('A', { paydays: [payday], terms }, [], day, day).find((candidate) => candidate.periodStart <= day && candidate.periodEnd >= day)!;
        return { ...period, amounts: baseOf(period.baseParts, cents).amounts, split: describeBaseSplit(period.baseParts, []) };
    };
    const monthly = paidOn('FREQ=MONTHLY;BYMONTHDAY=1', '2027-03-01');
    beforeEach(() => {
        versions = 0;
    });

    it('pays each day at the rate in force on it: Lucy, from £12 to £14 a month on April 10', () => {
        const april = periodOf(monthly, [from('2027-03-01', 12), from('2027-04-10', 14)], '2027-04-20');
        expect(april).toMatchObject({ periodStart: '2027-04-01', periodEnd: '2027-04-30', fraction: 1, review: null, amounts: { GBP: 13.4 }, split: '9 days at £12.00 · 21 days at £14.00' });
        expect(april.baseParts.map((part) => [part.termsId, part.firstDay, part.lastDay])).toEqual([
            ['v1', '2027-04-01', '2027-04-09'],
            ['v2', '2027-04-10', '2027-04-30'],
        ]);
    });

    it('is no split at all from a period\'s first day, or for a version that changes nothing about the rate', () => {
        const terms = [from('2027-03-01', 12), from('2027-04-01', 14)];
        expect(periodOf(monthly, terms, '2027-04-20')).toMatchObject({ amounts: { GBP: 14 }, split: null });
        expect(periodOf(monthly, terms, '2027-03-20')).toMatchObject({ amounts: { GBP: 12 }, split: null });
        expect(periodOf(monthly, [...terms, from('2027-04-15', 14)], '2027-04-20')).toMatchObject({ amounts: { GBP: 14 }, split: null });
    });

    it.each([
        ['weekly', 'FREQ=WEEKLY;BYDAY=MO', '2027-03-01', '2027-04-08', '3 days at £7.00 · 4 days at £14.00', 11],
        ['every two weeks', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO', '2027-03-01', '2027-04-08', '10 days at £7.00 · 4 days at £14.00', 9],
    ])('is shared out the same way %s', (_name, rrule, start, changes, split, amount) => {
        expect(periodOf(paidOn(rrule, start), [from('2027-03-01', 7), from(changes, 14)], changes)).toMatchObject({ amounts: { GBP: amount }, split });
    });

    it("keeps one period when the schedule form has only written the same rule in its own words", () => {
        const own = (version: AllowanceTerms, rrule: string) => ({ ...version, schedule: { rrule, startDate: '2027-03-01', delayDays: 0 } });
        const raise = (before: string, after: string) => memberPeriods('A', { paydays: [], terms: [own(from('2027-03-01', 12), before), own(from('2027-04-10', 14), after)] }, [], '2027-04-01', '2027-04-30').map((period) => [period.periodStart, period.periodEnd, period.review]);
        expect(raise('FREQ=MONTHLY;BYMONTHDAY=1', 'FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=1')).toEqual([['2027-04-01', '2027-04-30', null]]);
        expect(raise('RRULE:BYDAY=TH,MO;FREQ=WEEKLY', 'FREQ=WEEKLY;BYDAY=MO,TH')).toHaveLength(9);
        // A different day of the month is a new schedule, and cuts April where it begins.
        expect(raise('FREQ=MONTHLY;BYMONTHDAY=1', 'FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=10')[0]).toEqual(['2027-04-01', '2027-04-09', 'partial']);
    });

    it('counts a base gained or given up partway through for the days it was there', () => {
        expect(periodOf(monthly, [from('2027-03-01', null), from('2027-04-10', 14)], '2027-04-20')).toMatchObject({ amounts: { GBP: 9.8 }, split: '9 days with no base · 21 days at £14.00' });
        expect(periodOf(monthly, [from('2027-04-10', 14)], '2027-04-20')).toMatchObject({ amounts: { GBP: 9.8 }, split: '9 days with no base · 21 days at £14.00' });
        const given = periodOf(monthly, [from('2027-03-01', 12), from('2027-04-10', null)], '2027-04-20');
        expect(given).toMatchObject({ amounts: { GBP: 3.6 }, split: '9 days at £12.00 · 21 days with no base' });
        expect(baseOf(given.baseParts, cents).unit).toBe('GBP');
    });

    it('gives a base in two units when the unit changes, and three rates when it changes twice', () => {
        const two = periodOf(monthly, [from('2027-03-01', 12), from('2027-04-16', 20, 'EUR')], '2027-04-20');
        expect(two.amounts).toEqual({ GBP: 6, EUR: 10 });
        expect(baseOf(two.baseParts, cents).unit).toBe('EUR');
        expect(periodOf(monthly, [from('2027-03-01', 12), from('2027-04-11', 15), from('2027-04-21', 18)], '2027-04-20')).toMatchObject({ amounts: { GBP: 15 }, split: '10 days at £12.00 · 10 days at £15.00 · 10 days at £18.00' });
    });

    it('goes by the newest version, so a later change from an earlier day replaces what it covers', () => {
        const terms = [from('2027-03-01', 12), from('2027-04-20', 14), from('2027-04-10', 15)];
        expect(periodOf(monthly, terms, '2027-04-20')).toMatchObject({ split: '9 days at £12.00 · 21 days at £15.00' });
    });

    it('shares out only the part of a cycle a partial period is', () => {
        // The payday moves from the 1st to Thursdays on April 15: 14 days of April's 30, seven at each rate.
        const thursdays = { ...paidOn('FREQ=WEEKLY;BYDAY=TH', '2027-04-15'), id: 'moved', version: 2 };
        const terms = [from('2027-03-01', 12), from('2027-04-08', 15)];
        const [partial] = memberPeriods('A', { paydays: [monthly, thursdays], terms }, [], '2027-04-02', '2027-04-14').filter((period) => period.periodStart === '2027-04-01');
        expect(partial).toMatchObject({ periodEnd: '2027-04-14', review: 'partial' });
        expect(baseOf(partial!.baseParts, cents).amounts).toEqual({ GBP: 6.3 });
    });
});
