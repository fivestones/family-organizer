import { expect, it } from 'vitest';
import { baseFor, memberPeriods, suggestedPayday, upcomingCycles, type AllowanceTerms } from '@family-organizer/data/chores/payday';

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
    expect(baseFor(own, periods[0]!.fraction, () => 2).amount).toBe(17.5);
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
