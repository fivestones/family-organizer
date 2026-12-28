// @vitest-environment jsdom

import React from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Chore } from '@family-organizer/data';
import type { TestDevice } from '@/test/utils/device';
import { openScreenDevice } from '@/test/utils/screen-device';
import { aChore } from '../../utils/chores';

// The list of all chores on PowerSync, over a real local database.

const DANA = '00000000-0000-4000-8000-000000000001';

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock('@/components/sync/session', () => ({ useIsParent: () => true, useCurrentMember: () => ({ id: DANA, name: 'Dana', role: 'parent' }) }));
vi.mock('@/components/sync/auth/CheckingOff', () => ({ useCheckingOff: () => ({ askToLogIn: vi.fn() }) }));

import AllChoresInventory from '@/components/sync/chores/AllChoresInventory';

const FAMILY = [
    { id: 'jack', name: 'Jack', role: 'child' },
    { id: 'josh', name: 'Josh', role: 'child' },
] as never;
const CHORES = [
    aChore({ id: 'dog', title: 'Feed the dog', startDate: '2027-03-01', assigneeIds: ['josh'] }),
    aChore({ id: 'dishes-jack', title: 'Unload the dishwasher', startDate: '2027-03-12', assigneeIds: ['jack'] }),
    aChore({ id: 'dishes-josh', title: 'Unload the dishwasher', startDate: '2027-03-01', assigneeIds: ['josh'] }),
    aChore({ id: 'over', title: 'Water the seedlings', startDate: '2027-02-01', rrule: 'FREQ=DAILY;UNTIL=20270207', assigneeIds: ['jack'] }),
];

let device: TestDevice;
beforeEach(async () => {
    Object.assign(window.HTMLElement.prototype, { scrollIntoView: () => undefined, scrollTo: () => undefined, hasPointerCapture: () => false });
    device = await openScreenDevice({ type: 'parent', familyMemberId: DANA });
});
afterEach(async () => {
    cleanup();
    await device.close();
});

const show = (duplicateChore: (chore: Chore) => void = () => undefined) =>
    render(
        <AllChoresInventory
            chores={CHORES}
            completions={[]}
            taskSeries={[]}
            familyMembers={FAMILY}
            referenceDate={new Date('2027-03-05T00:00:00Z')}
            updateChore={() => undefined}
            updateChoreSchedule={async () => undefined}
            duplicateChore={duplicateChore}
            unitDefinitions={[]}
            canEditChores
            allChores={CHORES}
        />
    );
const listed = () => screen.queryAllByRole('button', { name: /Open details/ }).map((card) => card.textContent ?? '');

describe('the list of all chores', () => {
    it('finds a chore that starts later, or is over, while Active is the filter', async () => {
        const user = userEvent.setup();
        show();
        expect(listed()).toHaveLength(2);
        await user.type(screen.getByRole('textbox', { name: 'Search all chores' }), 'dishwasher');
        expect(listed()).toHaveLength(2);
        expect(listed()[1]).toContain('Starts Fri, Mar 12');
        expect(screen.getByRole('status')).toHaveTextContent('2 chores found, whatever their status.');

        await user.clear(screen.getByRole('textbox', { name: 'Search all chores' }));
        await user.type(screen.getByRole('textbox', { name: 'Search all chores' }), 'jack');
        expect(listed().map((card) => /dishwasher|seedlings/.exec(card)?.[0])).toEqual(['dishwasher', 'seedlings']);
        await user.type(screen.getByRole('textbox', { name: 'Search all chores' }), 'zzz');
        expect(listed()).toHaveLength(0);
        expect(screen.getByText(/No chore is called “jackzzz”/)).toBeInTheDocument();

        // Without a search the filter narrows the list again.
        await user.click(screen.getByRole('button', { name: 'Clear search' }));
        expect(listed()).toHaveLength(2);
        await user.click(screen.getByRole('button', { name: 'Starts later (1)' }));
        expect(listed()).toHaveLength(1);
    });

    it('tells the two dishwasher jobs apart, and says nothing more about the others', async () => {
        const user = userEvent.setup();
        show();
        await user.click(screen.getByRole('button', { name: 'All (4)' }));
        const cards = screen.getAllByRole('button', { name: /Open details/ });
        const card = (text: string) => cards.find((each) => each.textContent?.includes(text))!;
        expect(within(card('Jack · from Fri, Mar 12')).getByText('Unload the dishwasher')).toBeInTheDocument();
        expect(card('Josh · from Mon, Mar 1')).toBeTruthy();
        expect(card('Feed the dog').textContent).not.toContain('from Mar');
    });

    it('starts a new chore from one', async () => {
        const user = userEvent.setup();
        const duplicated = vi.fn();
        show(duplicated);
        await user.click(screen.getByRole('button', { name: /Feed the dog/ }));
        await user.click(await screen.findByRole('button', { name: 'Duplicate' }));
        expect(duplicated).toHaveBeenCalledWith(CHORES[0]);
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
});
