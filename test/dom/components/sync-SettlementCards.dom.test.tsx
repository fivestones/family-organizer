// @vitest-environment jsdom

import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import PeriodBreakdown from '@/components/sync/money/PeriodBreakdown';
import SettledPeriodReview from '@/components/sync/money/SettledPeriodReview';
import type { UnitDefinition } from '@/lib/money-format';
import { reviewPeriod, unitPrecision, type BoardReview, type Settlement } from '@family-organizer/data';
import { aChore, aCompletion } from '../../utils/chores';

const UNITS = [{ id: 'gbp', code: 'GBP', symbol: '£', isMonetary: true }] as unknown as UnitDefinition[];

function figures() {
    return within(screen.getByTestId('period-breakdown'))
        .getAllByRole('term')
        .map((term) => term.textContent);
}

describe('the chore share of a period never settled', () => {
    it('is marked edited only when the amount typed differs from the share as the currency counts it', () => {
        const period = { totalWeight: 8, completedWeight: 1, percentage: 12.5, calculatedAmount: 0.63, fixedRewardsEarned: {}, upForGrabsContributionPercentage: 0 };
        const { rerender } = render(<PeriodBreakdown period={period} currency="GBP" unitDefinitions={UNITS} editedAmount={0.63} precision={2} />);
        expect(screen.queryByText(/Edited from/)).toBeNull();

        rerender(<PeriodBreakdown period={period} currency="GBP" unitDefinitions={UNITS} editedAmount={0.62} precision={2} />);
        expect(figures().join(' ')).toContain('Edited from £0.63');
    });
});

describe('a settled period whose work has changed', () => {
    const cat = aChore({ id: 'cat', title: 'Cat', startDate: '2026-11-02', rrule: 'FREQ=DAILY', assigneeIds: ['theo'], weight: 1 });
    const week = ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-06', '2026-11-07', '2026-11-08'].map((day) => aCompletion('cat', 'theo', day));
    const settled: Settlement = {
        id: 'settlement',
        familyMemberId: 'theo',
        periodStart: '2026-11-02',
        periodEnd: '2026-11-08',
        revision: 0,
        outcome: 'paid',
        unit: 'GBP',
        allowanceAmount: 7,
        termsId: 'terms',
        cycleFraction: 1,
        totalWeight: 7,
        completedWeight: 6,
        entitlement: { GBP: 6 },
        paid: { GBP: 6 },
        edited: false,
        createdBy: 'ruth',
        createdAt: '2026-11-09T18:00:00.000Z',
    };
    const base = { amount: 7, unit: 'GBP', termsId: 'terms', fraction: 1 };
    const items = week.map((completion) => ({ settlementId: 'settlement', completionId: completion.id, choreId: 'cat', dateDue: completion.dateDue, done: true, weight: 1, rewardAmount: null, rewardUnit: null, rewardPaid: false }));
    const thursday = aCompletion('cat', 'theo', '2026-11-05');
    const review: BoardReview = {
        ...reviewPeriod(
            { id: 'theo' },
            { periodStart: '2026-11-02', periodEnd: '2026-11-08', base, chores: [cat], completions: [...week, thursday], settlements: [settled], items, coveredElsewhere: new Set(), rewardPayments: [], legacyPaid: {} },
            (unit) => unitPrecision(unit)
        ),
        memberId: 'theo',
        payableOn: null,
        state: 'due',
        fraction: 1,
        schedule: null,
        scheduleReview: null,
    };

    it('reads as what was paid, what is owed in full now, and the difference, with the work that changed', () => {
        render(<SettledPeriodReview review={review} currency="GBP" unitDefinitions={UNITS} choreTitles={new Map([['cat', 'Cat']])} memberNames={new Map()} />);
        const card = screen.getByTestId('settled-period-review');
        expect(within(card).getByText('Paid').closest('div')?.textContent).toContain('£6.00');
        expect(within(card).getByText('Now owed in full').closest('div')?.textContent).toContain('£7.00');
        expect(screen.getByTestId('settled-period-difference').textContent).toBe('£1.00');
        expect(within(card).getByRole('list', { name: 'What changed' }).textContent).toMatch(/Cat, .*Nov 5.*: done after it was settled\+1 weight/);
        expect(within(card).queryByText(/Corrections so far/)).toBeNull();
    });

    it('says why a parent should look before paying a period they once paid by hand', () => {
        const byHand = reviewPeriod(
            { id: 'theo' },
            { periodStart: '2026-11-02', periodEnd: '2026-11-08', base, chores: [cat], completions: [...week, thursday], settlements: [{ ...settled, paid: { GBP: 5 }, edited: true }], items, coveredElsewhere: new Set(), rewardPayments: [], legacyPaid: {} },
            (unit) => unitPrecision(unit)
        );
        render(<SettledPeriodReview review={{ ...byHand, memberId: 'theo', payableOn: null, state: 'due', fraction: 1, schedule: null, scheduleReview: null }} currency="GBP" unitDefinitions={UNITS} choreTitles={new Map()} memberNames={new Map()} />);
        expect(screen.getByText(/It was paid £5\.00 by hand\. Only the change in the work since is offered\./)).toBeTruthy();
        expect(screen.getByTestId('settled-period-difference').textContent).toBe('£1.00');
    });
});
