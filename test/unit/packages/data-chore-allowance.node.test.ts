import { describe, expect, it } from 'vitest';
import { RRule } from 'rrule';
import { vi } from 'vitest';
import { allowancePeriodDetails, allowancePeriodForDate, choreDaysForMemberInPeriod, expandUpForGrabsAwardIds, upForGrabsClaims } from '@family-organizer/data';
import { freezeTime } from '@/test/utils/fake-clock';
import { aChore, aCompletion } from '../../utils/chores';

// The same cases the old chore-utils suite holds for allowance periods, over the data layer's own chores and
// completions.

const days = (dates: Date[]) => dates.map((date) => date.toISOString().slice(0, 10));

describe('an allowance period', () => {
    it('runs from the payday on or before a day to the day before the next, for a weekly allowance', () => {
        const period = allowancePeriodForDate(new Date('2026-03-05T12:00:00Z'), 'FREQ=WEEKLY', '2026-03-02');
        expect(period?.startDate.toISOString().slice(0, 10)).toBe('2026-03-02');
        expect(period?.endDate.toISOString().slice(0, 10)).toBe('2026-03-08');
    });

    it('is nothing before the first payday', () => {
        expect(allowancePeriodForDate(new Date('2026-02-28T12:00:00Z'), 'FREQ=WEEKLY', '2026-03-02')).toBeNull();
    });

    it('does not expand every payday of a rule with a count', () => {
        const allSpy = vi.spyOn(RRule.prototype, 'all');
        const period = allowancePeriodForDate(new Date('2026-03-11T12:00:00Z'), 'FREQ=DAILY;COUNT=10', '2026-03-02');
        expect(period?.startDate.toISOString().slice(0, 10)).toBe('2026-03-11');
        expect(period?.endDate.toISOString().slice(0, 10)).toBe('2026-03-11');
        expect(allSpy).not.toHaveBeenCalled();
        allSpy.mockRestore();
    });
});

describe('a chore’s days in a period', () => {
    it('are only those it falls to the member on', () => {
        const chore = aChore({ id: 'rotating', startDate: '2026-03-01', rrule: 'FREQ=DAILY', rotationType: 'daily', assigneeIds: ['kid-a', 'kid-b'] });
        expect(days(choreDaysForMemberInPeriod(chore, 'kid-a', new Date('2026-03-01T00:00:00Z'), new Date('2026-03-05T23:59:59Z')))).toEqual(['2026-03-01', '2026-03-03', '2026-03-05']);
    });

    it('are the one day of a chore that does not repeat, when it is the member’s and in the period', () => {
        const chore = aChore({ id: 'one-off', startDate: '2026-03-04', rrule: null, assigneeIds: ['kid-a'] });
        expect(days(choreDaysForMemberInPeriod(chore, 'kid-a', new Date('2026-03-01T00:00:00Z'), new Date('2026-03-10T00:00:00Z')))).toEqual(['2026-03-04']);
        expect(choreDaysForMemberInPeriod(chore, 'kid-b', new Date('2026-03-01T00:00:00Z'), new Date('2026-03-10T00:00:00Z'))).toEqual([]);
        expect(choreDaysForMemberInPeriod(chore, 'kid-a', new Date('2026-03-05T00:00:00Z'), new Date('2026-03-10T00:00:00Z'))).toEqual([]);
    });
});

describe('a period’s sums', () => {
    it('weigh what was given and what was done, with fixed rewards apart and what up for grabs added', () => {
        freezeTime(new Date('2026-03-08T12:00:00Z'));
        const chores = [
            aChore({ id: 'regular', startDate: '2026-03-01', rrule: 'FREQ=DAILY', assigneeIds: ['kid-a'], weight: 2 }),
            aChore({ id: 'ufg-weight', startDate: '2026-03-01', rrule: 'FREQ=DAILY', assigneeIds: ['kid-a', 'kid-b'], weight: 3, isUpForGrabs: true, rewardType: 'weight' }),
            aChore({ id: 'ufg-fixed', startDate: '2026-03-01', rrule: 'FREQ=DAILY', assigneeIds: ['kid-a', 'kid-b'], weight: 0, isUpForGrabs: true, rewardType: 'fixed', rewardAmount: 4, rewardCurrency: 'usd' }),
        ];
        const completions = [
            aCompletion('regular', 'kid-a', '2026-03-01', { id: 'c1' }),
            aCompletion('regular', 'kid-a', '2026-03-02', { id: 'c2', completedAt: null }),
            aCompletion('ufg-weight', 'kid-a', '2026-03-03', { id: 'c3' }),
            aCompletion('ufg-fixed', 'kid-a', '2026-03-04', { id: 'c4' }),
            aCompletion('regular', 'kid-a', '2026-03-20', { id: 'c5' }), // outside the period
        ];

        const result = allowancePeriodDetails('kid-a', new Date('2026-03-01T00:00:00Z'), new Date('2026-03-07T00:00:00Z'), 100, chores, completions);

        expect(result).toMatchObject({
            familyMemberId: 'kid-a',
            totalWeight: 14, // 7 days, weight 2
            completedWeight: 5, // regular done (2) and up for grabs by weight done (3)
            calculatedAmount: (5 / 14) * 100,
            fixedRewardsEarned: { USD: 4 },
            completionsToMark: ['c1', 'c2', 'c3', 'c4'],
        });
        expect(result.percentage).toBeCloseTo((5 / 14) * 100, 6);
        expect(result.upForGrabsContributionPercentage).toBeCloseTo((3 / 14) * 100, 6);
        expect(result.lastCalculatedAt.toISOString()).toBe('2026-03-08T12:00:00.000Z');
    });
});

describe('claims of a chore up for grabs', () => {
    it('go to the earliest, which carries the others when it is paid', () => {
        const chores = [aChore({ id: 'ufg', isUpForGrabs: true }), aChore({ id: 'regular' })];
        const claims = upForGrabsClaims(
            [
                aCompletion('ufg', 'kid-b', '2026-03-02', { id: 'later', completedAt: '2026-03-02T08:02:00Z' }),
                aCompletion('ufg', 'kid-a', '2026-03-02', { id: 'earlier', completedAt: '2026-03-02T08:01:00Z' }),
                aCompletion('regular', 'kid-a', '2026-03-02', { id: 'regular-claim', completedAt: '2026-03-02T08:00:00Z' }),
            ],
            chores
        );

        expect(claims.supersededCompletionIds).toEqual(new Set(['later']));
        expect(claims.completionIdsByWinnerId.get('earlier')).toEqual(['later', 'earlier']);
        expect(claims.completionIdsByWinnerId.has('regular-claim')).toBe(false);
        expect(expandUpForGrabsAwardIds(['earlier', 'regular-claim'], claims.completionIdsByWinnerId)).toEqual(['later', 'earlier', 'regular-claim']);
    });
});
