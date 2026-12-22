// @vitest-environment jsdom

import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assigneesOn, dayToDate, useChoreBoard, useFamilyMembers, type Day } from '@family-organizer/data';
import { readChore } from '@family-organizer/data/powersync/chores';
import type { TestDevice } from '@/test/utils/device';
import { openScreenDevice } from '@/test/utils/screen-device';
import NotToday from '@/components/sync/chores/NotToday';
import SkippedToday from '@/components/sync/chores/SkippedToday';

const session = vi.hoisted(() => ({ isParent: true }));
vi.mock('@/components/sync/session', async (original) => ({ ...(await original<typeof import('@/components/sync/session')>()), useIsParent: () => session.isParent }));

// "Not today" over a real local database: five of the Hayes–Tran children on Good Friday, March 26, with no school.

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [KIM, LIAM, ZOE, EZRA] = [uuid(1), uuid(2), uuid(3), uuid(4)];
const [BAGS, LUNCHES, UNIFORM, DISHES, TRASH, HENS] = [uuid(11), uuid(12), uuid(13), uuid(14), uuid(15), uuid(16)];
const SCHOOL = uuid(21);
const FRIDAY = '2027-03-26';

let device: TestDevice;
beforeEach(async () => {
    session.isParent = true;
    Object.assign(window.HTMLElement.prototype, { scrollIntoView: () => undefined, scrollTo: () => undefined, hasPointerCapture: () => false, releasePointerCapture: () => undefined });
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${FRIDAY}T09:00:00`) });
    device = await openScreenDevice({ type: 'parent', familyMemberId: KIM });
    await device.receive('family_members', [[KIM, 'Kim', 'parent'], [LIAM, 'Liam', 'child'], [ZOE, 'Zoe', 'child'], [EZRA, 'Ezra', 'child']].map(([id, name, role], index) => ({ id, name, role, sort_order: index })));
    const chores: Array<[string, string, string[], Record<string, unknown>]> = [
        [BAGS, 'Pack school bag', [LIAM, ZOE], { is_joint: 1 }],
        [LUNCHES, 'Make lunches', [ZOE], {}],
        [UNIFORM, 'Iron the uniforms', [LIAM], {}],
        [DISHES, 'Dishes', [LIAM, ZOE, EZRA], { rotation_type: 'daily', weight: 2 }],
        [TRASH, 'Trash', [EZRA, LIAM], { rotation_type: 'weekly', rrule: 'FREQ=WEEKLY;BYDAY=FR' }],
        [HENS, 'Feed the hens', [EZRA], {}],
    ];
    await device.receive('chores', chores.map(([id, title], index) => ({ id, title, sort_order: index, exdates: '[]', created_at: '2027-03-01T00:00:00.000Z' })));
    await device.receive('chore_versions', chores.map(([id, , people, more]) => ({
        id: `${id}.${FRIDAY}`, chore_id: id, effective_from: FRIDAY, start_date: FRIDAY, rrule: 'FREQ=DAILY', is_ended: 0, assignee_ids: JSON.stringify(people), rotation_type: 'none', is_joint: 0, is_up_for_grabs: 0,
        reward_type: 'weight', weight: 1, changed_at: '2027-03-01T00:00:00.000Z', ...more,
    })));
    await device.receive('routines', [{ id: SCHOOL, name: 'School morning', on_step_overrun: 'wait', sort_order: 0, created_at: '2027-03-01T00:00:00.000Z' }]);
    await device.receive('routine_steps', [BAGS, LUNCHES].map((id, position) => ({ id: `${SCHOOL}.${id}`, routine_id: SCHOOL, chore_id: id, position })));
});
afterEach(async () => {
    cleanup();
    vi.useRealTimers();
    await device.close();
});

/** The menu and the strip as the day list shows them. */
function Day({ day = FRIDAY, today = FRIDAY, memberId = 'All' }: { day?: Day; today?: Day; memberId?: string }) {
    const { data: family } = useFamilyMembers();
    const { data: board, isLoading } = useChoreBoard(day);
    if (isLoading || family.length === 0) return null;
    return (
        <>
            <SkippedToday chores={board.chores} completions={board.completions} family={family} day={day} today={today} memberId={memberId} />
            <NotToday chores={board.chores} completions={board.completions} routines={board.routines} family={family} day={day} today={today} />
        </>
    );
}
const choose = async (item: string | RegExp) => {
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Not today' }));
    await user.click(await screen.findByRole('menuitem', { name: item }));
};
const openSkip = async (props: React.ComponentProps<typeof Day> = {}) => {
    render(<Day {...props} />);
    await choose(/Skip chores/);
    return screen.findByRole('dialog', { name: /Skip chores/ });
};
const box = (name: RegExp | string) => screen.getByRole('checkbox', { name });
const skips = () => device.device.db.getAll<{ chore_id: string; day: string; reason: string | null; entered_on: string }>('SELECT chore_id, day, reason, entered_on FROM chore_skips ORDER BY chore_id');
const who = async (choreId: string, days: Day[]) => {
    const chore = (await readChore(device.device.db, choreId))!;
    return days.map((day) => assigneesOn(chore, dayToDate(day)));
};

describe('skipping chores', () => {
    it('takes a whole routine and other chores off the day in one go, with one reason', async () => {
        const dialog = await openSkip();
        expect(dialog.textContent).toContain('Skip chores today');
        expect(within(dialog).getAllByRole('region').map((group) => group.getAttribute('aria-label'))).toEqual(['School morning', 'Other chores']);
        expect(within(dialog).getByRole('region', { name: 'School morning' }).textContent).toContain('Pack school bag · Liam, Zoe');
        fireEvent.click(box('School morning'));
        fireEvent.click(box(/^Iron the uniforms/));
        fireEvent.change(screen.getByLabelText('Reason (optional)'), { target: { value: 'Good Friday' } });
        fireEvent.click(screen.getByRole('button', { name: 'Skip 3 chores' }));
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 5000 });
        expect(await skips()).toEqual([BAGS, LUNCHES, UNIFORM].map((id) => ({ chore_id: id, day: FRIDAY, reason: 'Good Friday', entered_on: FRIDAY })));

        const strip = await screen.findByRole('region', { name: 'Skipped chores' });
        await waitFor(() => expect(strip.textContent).toContain('3 chores are off today · Good Friday'));
    });

    it('says whose turn waits, and until when, before it is saved', async () => {
        const dialog = await openSkip();
        fireEvent.click(within(dialog).getByRole('checkbox', { name: /^Dishes/ }));
        fireEvent.click(within(dialog).getByRole('checkbox', { name: /^Trash/ }));
        const changes = within(dialog).getByRole('region', { name: 'What changes' });
        expect(changes.textContent).toContain('Dishes · Liam does it tomorrow instead.');
        expect(changes.textContent).toContain('Trash · Ezra’s week starts on Fri, Apr 2 instead.');
        expect(changes.textContent).toContain('Later turns move by one.');
        fireEvent.click(screen.getByRole('button', { name: 'Skip 2 chores' }));
        await waitFor(async () => expect(await skips()).toHaveLength(2), { timeout: 5000 });
        expect(await who(DISHES, [FRIDAY, '2027-03-27', '2027-03-28', '2027-03-29', '2027-03-30'])).toEqual([[], [LIAM], [ZOE], [EZRA], [LIAM]]);
        expect(await who(TRASH, [FRIDAY, '2027-04-02', '2027-04-09'])).toEqual([[], [EZRA], [LIAM]]);
    });

    it('for a day already past gives the turn to the first one after today', async () => {
        const dialog = await openSkip({ today: '2027-03-28' });
        expect(dialog.textContent).toContain('Skip chores on Friday, March 26');
        fireEvent.click(within(dialog).getByRole('checkbox', { name: /^Dishes/ }));
        expect(within(dialog).getByRole('region', { name: 'What changes' }).textContent).toContain('Dishes · Liam does it tomorrow instead.');
        fireEvent.click(screen.getByRole('button', { name: 'Skip 1 chore' }));
        await waitFor(async () => expect(await skips()).toMatchObject([{ day: FRIDAY, entered_on: '2027-03-28' }]), { timeout: 5000 });
        expect(await who(DISHES, ['2027-03-27', '2027-03-28', '2027-03-29', '2027-03-30'])).toEqual([[ZOE], [EZRA], [LIAM], [LIAM]]);
    });

    it('says so when a week already paid will be put right', async () => {
        await device.receive('allowance_settlements', [
            { id: uuid(90), family_member_id: EZRA, period_start: '2027-03-22', period_end: '2027-03-28', revision: 0, outcome: 'paid', assigned_weights: JSON.stringify({ [HENS]: 3 }), total_weight: 3, completed_weight: 2, paid: '{"GBP":1}', entitlement: '{"GBP":1}', edited: 0, created_at: '2027-03-29T09:00:00.000Z' },
        ]);
        const dialog = await openSkip({ today: '2027-03-30' });
        fireEvent.click(within(dialog).getByRole('checkbox', { name: /^Feed the hens/ }));
        await waitFor(() => expect(within(dialog).getByRole('region', { name: 'What changes' }).textContent).toContain('Ezra · Monday, March 22 to Sunday, March 28 is paid. A correction will be offered at payday.'));
    });

    it('does not offer a chore that someone has checked off', async () => {
        await device.receive('chore_completions', [{ id: uuid(80), chore_id: BAGS, completed_by: LIAM, date_due: FRIDAY, completed_at: `${FRIDAY}T08:00:00.000Z`, not_done: 0, allowance_awarded: 0 }]);
        const dialog = await openSkip();
        expect(within(dialog).queryByRole('checkbox', { name: /^Pack school bag/ })).toBeNull();
        expect(within(dialog).getByRole('checkbox', { name: /^Make lunches/ })).toBeTruthy();
    });

    it('does not offer one that time off has left with nobody, unless someone is still wanted for it', async () => {
        const away = (memberId: string, n: number) => ({ id: uuid(n), family_member_id: memberId, first_day: FRIDAY, return_day: '2027-03-27', every_chore: 1, days_here: '[]', from_afternoon: 0, created_at: `${FRIDAY}T06:00:00.000Z` });
        await device.receive('time_off', [away(EZRA, 70), away(LIAM, 71)]);
        const dialog = await openSkip();
        // Only Ezra feeds the hens. The trash is for Ezra or Liam to pass on, and neither is here.
        expect(within(dialog).queryByRole('checkbox', { name: /^Feed the hens/ })).toBeNull();
        expect(within(dialog).getByRole('region', { name: 'Other chores' }).textContent).toBe('Other choresDishes · ZoeTrash · Nobody');
    });

    it('finds chores by title, person or routine in a long list, and selects what it found', async () => {
        const more = Array.from({ length: 6 }, (_, index) => ({ id: uuid(40 + index), title: `Spare ${index}` }));
        await device.receive('chores', more.map((chore, index) => ({ ...chore, sort_order: 20 + index, exdates: '[]', created_at: '2027-03-01T00:00:00.000Z' })));
        await device.receive('chore_versions', more.map(({ id }) => ({ id: `${id}.${FRIDAY}`, chore_id: id, effective_from: FRIDAY, start_date: FRIDAY, rrule: 'FREQ=DAILY', is_ended: 0, assignee_ids: JSON.stringify([KIM]), rotation_type: 'none', is_joint: 0, is_up_for_grabs: 0, reward_type: 'weight', weight: 1, changed_at: '2027-03-01T00:00:00.000Z' })));
        const dialog = await openSkip();
        const find = (value: string) => fireEvent.change(within(dialog).getByRole('searchbox'), { target: { value } });
        const titles = () => within(dialog).getAllByRole('listitem').map((item) => item.textContent!.split(' · ')[0]);
        find('school');
        expect(titles()).toEqual(['Pack school bag', 'Make lunches']);
        find('ezra');
        expect(titles()).toEqual(['Trash', 'Feed the hens']);
        fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Select all 2 found' }));
        find('');
        expect(screen.getByRole('button', { name: 'Skip 2 chores' })).toBeTruthy();
        find('nothing like it');
        expect(dialog.textContent).toContain('No open chore matches “nothing like it”.');
    });
});

it('gives one person the day off through the time off dialog', async () => {
    render(<Day />);
    await choose('Zoe');
    const dialog = await screen.findByRole('dialog', { name: 'Time off' });
    expect((await within(dialog).findByLabelText('Who is away') as HTMLSelectElement).selectedOptions[0]!.text).toBe('Zoe');
    expect((within(dialog).getByLabelText('First day off') as HTMLInputElement).value).toBe(FRIDAY);
    expect((within(dialog).getByLabelText('Back on') as HTMLInputElement).value).toBe('2027-03-27');
});

describe('the chores that are off', () => {
    const skipped = (choreId: string, reason: string | null = null, enteredOn = FRIDAY) => ({ id: `${choreId}.${FRIDAY}`, chore_id: choreId, day: FRIDAY, reason, entered_on: enteredOn, skipped_by: KIM, skipped_at: `${FRIDAY}T07:00:00.000Z` });

    it('are named with whose they were, and are put back one at a time or all at once', async () => {
        await device.receive('chore_skips', [skipped(DISHES), skipped(HENS, 'Neighbor did it'), skipped(LUNCHES)]);
        render(<Day />);
        const strip = await screen.findByRole('region', { name: 'Skipped chores' });
        expect(strip.textContent).toContain('3 chores are off today');
        fireEvent.click(within(strip).getByRole('button', { name: 'Show' }));
        expect(within(strip).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
            'Make lunches · ZoePut back',
            'Dishes · LiamLiam does it tomorrow instead.Put back',
            'Feed the hens · EzraNeighbor did itPut back',
        ]);
        fireEvent.click(within(strip).getByRole('button', { name: 'Put back Feed the hens' }));
        await waitFor(() => expect(strip.textContent).toContain('2 chores are off today'), { timeout: 5000 });
        fireEvent.click(within(strip).getByRole('button', { name: 'Put all 2 back' }));
        await waitFor(() => expect(screen.queryByRole('region', { name: 'Skipped chores' })).toBeNull(), { timeout: 5000 });
        expect(await who(DISHES, [FRIDAY, '2027-03-27'])).toEqual([[LIAM], [ZOE]]);
    });

    it('stay off once the turn that waited has come', async () => {
        await device.receive('chore_skips', [skipped(DISHES)]);
        render(<Day today="2027-03-27" />);
        const strip = await screen.findByRole('region', { name: 'Skipped chores' });
        expect(strip.textContent).toContain('Dishes was off yesterday');
        fireEvent.click(within(strip).getByRole('button', { name: 'Show' }));
        expect(strip.textContent).toContain('Liam’s turn moved to Sat, Mar 27.');
        expect(within(strip).queryByRole('button', { name: /Put/ })).toBeNull();
    });

    it('are only read by a child, and only those of the person on the screen', async () => {
        session.isParent = false;
        await device.receive('chore_skips', [skipped(HENS), skipped(LUNCHES)]);
        render(<Day memberId={ZOE} />);
        const strip = await screen.findByRole('region', { name: 'Skipped chores' });
        expect(strip.textContent).toContain('Make lunches is off today');
        fireEvent.click(within(strip).getByRole('button', { name: 'Show' }));
        expect(within(strip).queryByRole('button', { name: /Put/ })).toBeNull();
    });
});
