// @vitest-environment jsdom

import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Chore } from '@family-organizer/data';
import type { TestDevice } from '@/test/utils/device';
import { openScreenDevice } from '@/test/utils/screen-device';
import { aChore, changedFrom } from '../../utils/chores';
import DetailedChoreForm from '@/components/sync/chores/DetailedChoreForm';

// The chore form's "Applies from", over a real local database: the Brennans taking Patrick off the pans on April 18.

const CLARE = '00000000-0000-4000-8000-000000000001';
const FAMILY = [
    { id: 'patrick', name: 'Patrick', role: 'child' },
    { id: 'anna', name: 'Anna', role: 'child' },
    { id: 'grace', name: 'Grace', role: 'child' },
] as never;
const pans = aChore({ id: 'pans', title: 'Wash the pans', startDate: '2027-03-01', rotationType: 'daily', assigneeIds: ['patrick', 'anna', 'grace'], weight: 2 });

let device: TestDevice;
beforeEach(async () => {
    Object.assign(window.HTMLElement.prototype, { scrollIntoView: () => undefined, hasPointerCapture: () => false });
    // Only the date: the database under the form runs on real timers.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-04-18T12:00:00') });
    device = await openScreenDevice({ type: 'parent', familyMemberId: CLARE });
});
afterEach(async () => {
    cleanup();
    vi.useRealTimers();
    await device.close();
});

const open = (chore: Chore = pans) => {
    const update = vi.fn();
    render(<DetailedChoreForm familyMembers={FAMILY} onUpdate={update} initialChore={chore} initialDate={new Date('2027-04-18T00:00:00Z')} unitDefinitions={[]} />);
    return update;
};
const from = () => screen.getByLabelText('Applies from') as HTMLInputElement;
const applyFrom = (day: string) => fireEvent.change(from(), { target: { value: day } });
const person = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Update Chore' }));
const pastDays = () => screen.queryByRole('region', { name: 'Past days that change' });

describe('changing a chore from a day', () => {
    it("starts on the family's today, sends only what changed, and touches no day before", () => {
        const update = open();
        expect(from().value).toBe('2027-04-18');
        person('Patrick');
        expect(pastDays()).toBeNull();
        save();
        expect(update).toHaveBeenCalledWith({ title: 'Wash the pans', description: '', estimatedDurationSecs: null, timing: { mode: 'anytime' }, assigneeIds: ['anna', 'grace'] }, '2027-04-18');
    });

    it('lists the past days that change hands, and whose paid period they are in', async () => {
        await device.receive(
            'allowance_settlements',
            ['patrick', 'anna', 'grace'].map((id) => ({
                id: `${id}-march`, family_member_id: id, period_start: '2027-03-01', period_end: '2027-03-31', revision: 0, outcome: 'paid', unit: 'GBP',
                assigned_weights: JSON.stringify({ pans: 22 }), total_weight: 22, completed_weight: 22, created_at: '2027-04-01T18:00:00.000Z',
            }))
        );
        open();
        person('Patrick');
        applyFrom('2027-03-30');
        const past = pastDays()!;
        // Grace keeps March 30, whose turn it was. Patrick's March 31 goes to Anna, which moves two of the three in March.
        const days = within(past).getAllByRole('listitem').map((line) => line.textContent);
        expect(days.slice(0, 3)).toEqual(['Wed, Mar 31 · Patrick → Anna', 'Thu, Apr 1 · Anna → Grace', 'Fri, Apr 2 · Grace → Anna']);
        expect(within(past).getByRole('heading').textContent).toBe(`${days.length} past days change`);
        expect(days.at(-1)).toBe('Thu, Apr 15 · Patrick → Grace');
        await waitFor(() =>
            expect(within(past).getAllByText(/A correction will be offered at payday\./).map((line) => line.textContent)).toEqual([
                'Patrick · Monday, March 1 to Wednesday, March 31 is paid. A correction will be offered at payday.',
                'Anna · Monday, March 1 to Wednesday, March 31 is paid. A correction will be offered at payday.',
            ])
        );
    });

    it('shows the chore as it was on an earlier day, keeps what has been typed, and names a change already planned', () => {
        const history = changedFrom(changedFrom(pans, '2027-04-10', { weight: 5 }), '2027-05-01', { weight: 1 });
        const update = open(history);
        const weight = screen.getByLabelText('Weight') as HTMLInputElement;
        expect(weight.value).toBe('5');
        applyFrom('2027-04-02');
        expect(weight.value).toBe('2');
        fireEvent.change(weight, { target: { value: '3' } });
        expect(screen.getByText('A change from Saturday, April 10 is already planned.')).toBeTruthy();
        expect(screen.getByText('A change from Saturday, May 1 is already planned.')).toBeTruthy();
        applyFrom('2027-04-20');
        expect(weight.value).toBe('3');
        expect(screen.queryByText(/April 10 is already planned/)).toBeNull();
        save();
        expect(update).toHaveBeenCalledWith(expect.objectContaining({ weight: 3 }), '2027-04-20');
    });
});
