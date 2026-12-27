// @vitest-environment jsdom

import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import PeriodBreakdown from '@/components/sync/money/PeriodBreakdown';
import SettledPeriodReview from '@/components/sync/money/SettledPeriodReview';
import type { UnitDefinition } from '@/lib/money-format';
import { baseOf, reviewPeriod, unitPrecision, type BoardReview, type Settlement } from '@family-organizer/data';
import { aChore, aCompletion } from '../../utils/chores';

const UNITS = [{ id: 'gbp', code: 'GBP', symbol: '£', isMonetary: true }] as unknown as UnitDefinition[];

function figures() {
    return within(screen.getByTestId('period-breakdown'))
        .getAllByRole('term')
        .map((term) => term.textContent);
}

describe('the chore share of a period never settled', () => {
    it('is marked edited only when the amount typed differs from the share as the currency counts it', () => {
        const period = { totalWeight: 8, completedWeight: 1, upForGrabsWeight: 0, share: { GBP: 0.63 }, fixedRewards: {}, baseParts: [] };
        const { rerender } = render(<PeriodBreakdown period={period} currency="GBP" unitDefinitions={UNITS} editedAmount={0.63} precision={2} />);
        expect(screen.queryByText(/Edited from/)).toBeNull();

        rerender(<PeriodBreakdown period={period} currency="GBP" unitDefinitions={UNITS} editedAmount={0.62} precision={2} />);
        expect(figures().join(' ')).toContain('Edited from £0.63');
    });

    it('says how a base that changed partway through was shared out, and pays each unit it was in', () => {
        const baseParts = [
            { termsId: 'before', firstDay: '2026-11-01', lastDay: '2026-11-09', amount: 12, unit: 'GBP', fraction: 0.3 },
            { termsId: 'after', firstDay: '2026-11-10', lastDay: '2026-11-30', amount: 14, unit: 'GBP', fraction: 0.7 },
        ];
        const period = { totalWeight: 246, completedWeight: 208, upForGrabsWeight: 0, share: { GBP: 11.33 }, fixedRewards: {}, baseParts };
        const { rerender } = render(<PeriodBreakdown period={period} currency="GBP" unitDefinitions={UNITS} />);
        expect(figures()[0]).toContain('9 days at £12.00 · 21 days at £14.00');

        // Typing another amount changes the share in its own unit, and leaves the other as it was.
        rerender(<PeriodBreakdown period={{ ...period, share: { GBP: 5, EUR: 8 }, fixedRewards: { GBP: 2 } }} currency="EUR" unitDefinitions={UNITS} editedAmount={10} />);
        expect(screen.getByTestId('period-breakdown')).toHaveTextContent('This period pays£7.00, €10.00');
        expect(figures()[0]).toContain('Edited from €8.00');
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
        baseParts: [{ termsId: 'terms', firstDay: '2026-11-02', lastDay: '2026-11-08', amount: 7, unit: 'GBP', fraction: 1 }],
        assignedWeights: { cat: 7 },
        totalWeight: 7,
        completedWeight: 6,
        entitlement: { GBP: 6 },
        paid: { GBP: 6 },
        edited: false,
        createdBy: 'ruth',
        createdAt: '2026-11-09T18:00:00.000Z',
    };
    const base = baseOf(settled.baseParts!, (unit) => unitPrecision(unit));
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

    it('names what a parent changed: the job and the day, and one line for a time off however many jobs it is from', () => {
        const change = (choreId: string, cause: BoardReview['jobChanges'][number]['cause'], before: number, after: number) => ({ choreId, cause, assigned: { before, after }, done: { before: 0, after: 0 }, rewards: {} });
        const jobChanges = [
            change('cat', { kind: 'changed', from: '2026-11-05' }, 7, 3),
            change('pans', { kind: 'time-off', memberIds: ['theo'] }, 6, 2),
            change('bins', { kind: 'time-off', memberIds: ['theo'] }, 1, 0),
        ];
        const titles = new Map([['cat', 'Cat'], ['pans', 'Wash the pans'], ['bins', 'Bins']]);
        render(<SettledPeriodReview review={{ ...review, changes: [], jobChanges }} currency="GBP" unitDefinitions={UNITS} choreTitles={titles} memberNames={new Map([['theo', 'Theo']])} />);
        expect(within(screen.getByRole('list', { name: 'What changed' })).getAllByRole('listitem').map((line) => line.textContent)).toEqual([
            'Cat changed from Thu, Nov 5−4 weight to do',
            'Time off for TheoWash the pans, Bins−5 weight to do',
        ]);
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
