// @vitest-environment jsdom

import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assigneesOn, dayToDate, type Day } from '@family-organizer/data';
import { readChore } from '@family-organizer/data/powersync/chores';
import type { TestDevice } from '@/test/utils/device';
import { openScreenDevice } from '@/test/utils/screen-device';
import { TimeOffDialog } from '@/components/sync/chores/TimeOff';
import NobodyToday from '@/components/sync/chores/NobodyToday';

// The time-off dialog over a real local database: the Brennans, with Peter in bed from Monday, April 12, and Thomas's
// scout camp entered on the Sunday he came home.

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [CLARE, PETER, THOMAS, GRACE] = [uuid(1), uuid(2), uuid(3), uuid(4)];
const [CAT, PANS, TIDY, TEETH, PAJAMAS, BEDTIME] = [uuid(11), uuid(12), uuid(13), uuid(14), uuid(15), uuid(21)];

let device: TestDevice;
async function home(today: Day) {
    Object.assign(window.HTMLElement.prototype, { scrollIntoView: () => undefined, scrollTo: () => undefined, hasPointerCapture: () => false });
    // Only the date: the database under the dialog runs on real timers.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${today}T12:00:00`) });
    device = await openScreenDevice({ type: 'parent', familyMemberId: CLARE });
    await device.receive('family_members', [[CLARE, 'Clare', 'parent'], [PETER, 'Peter', 'child'], [THOMAS, 'Thomas', 'child'], [GRACE, 'Grace', 'child']].map(([id, name, role], index) => ({ id, name, role, sort_order: index })));
    const chore = (id: string, title: string, people: string[], more: Record<string, unknown> = {}) => ({ id, title, people, more });
    const chores = [
        chore(CAT, 'Feed the cat', [PETER]),
        chore(PANS, 'Wash the pans', [PETER, THOMAS, GRACE], { rotation_type: 'daily', weight: 2 }),
        chore(TIDY, 'Tidy my things', [PETER, THOMAS]),
        chore(TEETH, 'Brush teeth', [PETER, THOMAS], { weight: 0 }),
        chore(PAJAMAS, 'Pajamas on', [PETER], { weight: 0 }),
    ];
    await device.receive('chores', chores.map(({ id, title }, index) => ({ id, title, sort_order: index, exdates: '[]', created_at: '2027-03-01T00:00:00.000Z' })));
    await device.receive('chore_versions', chores.map(({ id, people, more }) => ({
        id: `${id}.2027-04-01`, chore_id: id, effective_from: '2027-04-01', start_date: '2027-04-01', rrule: 'FREQ=DAILY', is_ended: 0, assignee_ids: JSON.stringify(people), rotation_type: 'none', is_joint: 0, is_up_for_grabs: 0,
        reward_type: 'weight', weight: 1, changed_at: '2027-03-01T00:00:00.000Z', ...more,
    })));
    await device.receive('routines', [{ id: BEDTIME, name: 'Bedtime', on_step_overrun: 'wait', sort_order: 0, created_at: '2027-03-01T00:00:00.000Z' }]);
    await device.receive('routine_steps', [TEETH, PAJAMAS].map((id, position) => ({ id: `${BEDTIME}.${id}`, routine_id: BEDTIME, chore_id: id, position })));
}
afterEach(async () => {
    cleanup();
    vi.useRealTimers();
    await device.close();
});

const closed = vi.fn();
beforeEach(() => closed.mockReset());
const open = async (props: Partial<React.ComponentProps<typeof TimeOffDialog>> = {}) => {
    render(<TimeOffDialog open onOpenChange={closed} memberId={PETER} {...props} />);
    return screen.findByRole('group', { name: 'Jobs' });
};
const set = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => screen.getByRole('button', { name: 'Save time off' }) as HTMLButtonElement;
/** Saves as a person can: once the checkoffs for the dates chosen have been read, which is when the button takes a click. */
const clickSave = async () => {
    await waitFor(() => expect(save().disabled).toBe(false), { timeout: 5000 });
    fireEvent.click(save());
};
const shown = () => within(screen.getByRole('region', { name: 'What changes' }));
const who = async (choreId: string, days: Day[]) => {
    const chore = (await readChore(device.device.db, choreId))!;
    return days.map((day) => assigneesOn(chore, dayToDate(day)));
};

describe('entering time off', () => {
    beforeEach(() => home('2027-04-12'));

    it('has every job checked in its group, asks who feeds the cat, and saves once that is chosen', async () => {
        const jobs = await open();
        set('Back on', '2027-04-19');
        expect(within(jobs).getAllByRole('region').map((group) => group.getAttribute('aria-label'))).toEqual(['Rotations', 'Only Peter', 'Their own jobs', 'Routines']);
        expect(within(jobs).getAllByRole('checkbox').every((box) => box.getAttribute('aria-checked') === 'true')).toBe(true);
        expect(within(jobs).getByRole('region', { name: 'Routines' }).textContent).toContain('Bedtime · 2 steps');
        expect(save().disabled).toBe(true);
        expect(screen.getByText('Choose who covers what only Peter does.')).toBeTruthy();
        // Peter is not asked to stand in for himself.
        const cover = screen.getByLabelText('Who covers what only Peter does') as HTMLSelectElement;
        expect(Array.from(cover.options).map((option) => option.text)).toEqual(['Choose who covers', 'Clare', 'Thomas', 'Grace', 'Nobody, skip it']);

        fireEvent.change(cover, { target: { value: `person:${GRACE}` } });
        // April 13 is Peter's turn at the pans.
        const [monday, tuesday] = shown().getAllByRole('heading', { level: 4 }).map((heading) => heading.parentElement!.textContent);
        expect(monday).toBe('Mon, Apr 12Feed the cat · Peter → GraceSkipped: Tidy my things, Bedtime (2 steps)');
        expect(tuesday).toContain('Wash the pans · Peter → Thomas');
        expect(shown().getByText(/Peter −\d+ weight · /)).toBeTruthy();

        await clickSave();
        await waitFor(() => expect(closed).toHaveBeenCalledWith(false), { timeout: 5000 });
        expect(await who(CAT, ['2027-04-11', '2027-04-12', '2027-04-18', '2027-04-19'])).toEqual([[PETER], [GRACE], [GRACE], [PETER]]);
        expect(await who(PAJAMAS, ['2027-04-12'])).toEqual([[]]);
        const [upload] = await device.takeUploads();
        expect(upload!.operations.map(({ op, table }) => `${op} ${table}`)).toEqual(['PUT time_off', 'PUT time_off_jobs']);
    });

    it('from one chore, starts with only that one, and covers it alone', async () => {
        await open({ memberId: undefined, choreId: PANS, day: '2027-04-13' });
        expect((screen.getByLabelText('First day off') as HTMLInputElement).value).toBe('2027-04-13');
        expect(screen.getAllByRole('checkbox', { checked: true }).map((box) => box.closest('label')!.textContent)).toEqual(['Wash the pans']);
        // The turns are given back at Thomas's next one, which is the day after.
        fireEvent.click(screen.getByRole('switch', { name: 'Peter gives the turns back' }));
        expect(shown().getByText('Wash the pans · Thomas → Peter')).toBeTruthy();
        await clickSave();
        await waitFor(() => expect(closed).toHaveBeenCalled(), { timeout: 5000 });
        expect(await who(PANS, ['2027-04-13', '2027-04-14', '2027-04-15', '2027-04-16'])).toEqual([[THOMAS], [PETER], [GRACE], [PETER]]);
        expect(await who(CAT, ['2027-04-13'])).toEqual([[PETER]]);
    });

    it('is refused without a day to come back on', async () => {
        await open();
        set('Back on', '2027-04-12');
        expect(screen.getByText('The day Peter is back must come after the first day off.')).toBeTruthy();
        expect(save().disabled).toBe(true);
        // Moving the first day past the last takes the last with it.
        set('First day off', '2027-04-20');
        expect((screen.getByLabelText('Back on') as HTMLInputElement).value).toBe('2027-04-21');
    });
});

describe('on days already over', () => {
    beforeEach(async () => {
        await home('2027-04-18');
        await device.receive('chore_completions', [
            // Thomas did his own tidying before he left, and Grace took his turn at the pans.
            { id: uuid(31), chore_id: TIDY, completed_by: THOMAS, date_due: '2027-04-16', completed_at: '2027-04-16T08:00:00.000Z', not_done: 0, allowance_awarded: 0 },
            { id: uuid(32), chore_id: PANS, completed_by: GRACE, date_due: '2027-04-17', completed_at: '2027-04-17T19:00:00.000Z', not_done: 0, allowance_awarded: 0 },
        ]);
        await device.receive('allowance_settlements', [{
            id: uuid(41), family_member_id: THOMAS, period_start: '2027-04-10', period_end: '2027-04-16', revision: 0, outcome: 'paid', unit: 'GBP',
            assigned_weights: JSON.stringify({ [PANS]: 4, [TIDY]: 7 }), total_weight: 11, completed_weight: 1, created_at: '2027-04-17T08:00:00.000Z',
        }]);
    });

    it("saves over a brother's or sister's checkoff, asks about his own, and names the paid week", async () => {
        await open({ memberId: THOMAS, day: '2027-04-14' });
        set('Back on', '2027-04-19');
        const over = within(await screen.findByRole('region', { name: 'Days already over' }));
        await waitFor(() => expect(over.getByRole('heading').textContent).toBe('Keep Thomas’s checkoff?'));
        expect(over.getByRole('checkbox', { name: 'Fri, Apr 16 · Tidy my things' }).getAttribute('aria-checked')).toBe('true');
        await waitFor(() => expect(shown().getByText(/is paid\. A correction will be offered at payday\./).textContent).toBe('Thomas · Apr 10 to Apr 16 is paid. A correction will be offered at payday.'));
        // Grace did his turn on the 17th. The one on the 14th is over and was not done: it is nobody's, until whoever
        // covers is given it.
        expect(shown().getAllByText('Wash the pans · Thomas → Grace')).toHaveLength(1);
        fireEvent.click(over.getByRole('checkbox', { name: /Give the days before today/ }));
        expect(shown().getAllByText('Wash the pans · Thomas → Grace')).toHaveLength(2);
        fireEvent.click(over.getByRole('checkbox', { name: /Give the days before today/ }));

        await clickSave();
        await waitFor(() => expect(closed).toHaveBeenCalled(), { timeout: 5000 });
        expect(await who(PANS, ['2027-04-14', '2027-04-17'])).toEqual([[], [GRACE]]);
        expect(await who(TIDY, ['2027-04-15', '2027-04-16'])).toEqual([[PETER], [PETER, THOMAS]]);
    });
});

describe('time off already entered', () => {
    beforeEach(async () => {
        await home('2027-04-12');
        // Everyone on the pans is away on the 13th.
        await device.receive('time_off', [PETER, THOMAS, GRACE].map((id, index) => ({ id: uuid(51 + index), family_member_id: id, first_day: '2027-04-13', return_day: '2027-04-14', every_chore: 1, cover_by: null, owes_from: null, created_by: CLARE, created_at: `2027-04-12T0${index}:00:00.000Z` })));
    });

    it('is offered from the day no one is free, where naming someone puts it right', async () => {
        const chores = [await readChore(device.device.db, PANS), await readChore(device.device.db, CAT)].map((chore) => chore!);
        render(<NobodyToday chores={chores} day="2027-04-13" today="2027-04-12" />);
        // The cat was skipped by choice, so it is not counted.
        expect(screen.getByRole('status').textContent).toContain('1 job has no one on Tue, Apr 13Wash the pans');
        fireEvent.click(screen.getByRole('button', { name: 'Choose who covers' }));
        await screen.findByRole('group', { name: 'Jobs' });
        expect((screen.getByLabelText('Who is away') as HTMLSelectElement).selectedOptions[0]!.text).toBe('Peter');
        const cover = screen.getByLabelText('Who takes the turns') as HTMLSelectElement;
        // The others are away.
        expect(Array.from(cover.options).map((option) => option.text)).toEqual(['Next in the rotation', 'Clare', 'Nobody, skip it']);
        fireEvent.change(cover, { target: { value: `person:${CLARE}` } });
        await clickSave();
        await waitFor(() => expect(who(PANS, ['2027-04-13'])).resolves.toEqual([[CLARE]]), { timeout: 5000 });
    });

    it('shows what removing it gives back, and asks before it goes', async () => {
        await open({ timeOffId: uuid(51) });
        fireEvent.click(screen.getByRole('button', { name: 'Remove…' }));
        expect(shown().getByText('Feed the cat · Nobody → Peter')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Remove time off' }));
        await waitFor(() => expect(closed).toHaveBeenCalled(), { timeout: 5000 });
        expect(await who(CAT, ['2027-04-13'])).toEqual([[PETER]]);
    });
});
