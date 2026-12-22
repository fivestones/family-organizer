// @vitest-environment jsdom

import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assigneesOn, dayToDate, type Day, type FamilyMember } from '@family-organizer/data';
import { readChore } from '@family-organizer/data/powersync/chores';
import type { TestDevice } from '@/test/utils/device';
import { openScreenDevice } from '@/test/utils/screen-device';
import { TimeOffDialog } from '@/components/sync/chores/TimeOff';
import AwayNote from '@/components/sync/chores/AwayNote';
import NobodyToday from '@/components/sync/chores/NobodyToday';
import TimeAway from '@/components/sync/chores/TimeAway';

vi.mock('@/components/sync/session', async (original) => ({ ...(await original<typeof import('@/components/sync/session')>()), useIsParent: () => true }));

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
        await waitFor(() => expect(shown().getByText(/is paid\. A correction will be offered at payday\./).textContent).toBe('Thomas · Saturday, April 10 to Friday, April 16 is paid. A correction will be offered at payday.'));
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
        expect(screen.getByRole('status').textContent).toContain('1 job has no one on Tuesday, April 13Wash the pans');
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

describe('time off that repeats', () => {
    beforeEach(() => home('2027-04-12'));
    const radio = (name: string) => screen.getByRole('radio', { name });

    it('starts as a week at a time, with nobody to cover what only he does, and shows the first time round', async () => {
        const jobs = await open();
        set('Repeats', '2');
        expect((screen.getByLabelText('Back on') as HTMLInputElement).value).toBe('2027-04-19');
        expect((within(jobs.isConnected ? jobs : screen.getByRole('group', { name: 'Jobs' })).getByLabelText('Who covers what only Peter does') as HTMLSelectElement).selectedOptions[0]!.text).toBe('Nobody, skip it');
        // Seven days away, and none of the week he is home.
        await waitFor(() => expect(shown().getAllByRole('heading', { level: 4 }).map((heading) => heading.textContent)).toEqual(['Mon, Apr 12', 'Tue, Apr 13', 'Wed, Apr 14', 'Thu, Apr 15', 'Fri, Apr 16', 'Sat, Apr 17', 'Sun, Apr 18', 'Pay on these days']));
        expect(shown().getByText('After that, the same every other week.')).toBeTruthy();
        await clickSave();
        await waitFor(() => expect(closed).toHaveBeenCalled(), { timeout: 5000 });
        expect(await who(CAT, ['2027-04-12', '2027-04-18', '2027-04-19', '2027-04-25', '2027-04-26', '2027-05-03'])).toEqual([[], [], [PETER], [PETER], [], [PETER]]);
        // The pans were Peter's on the 28th, his second week away.
        expect(await who(PANS, ['2027-04-28'])).toEqual([[THOMAS]]);
    });

    it('needs him back before it comes round again', async () => {
        await open();
        set('Repeats', '1');
        set('Back on', '2027-04-19');
        expect(screen.getByText('Peter must be back before the time off comes round again on Monday, April 19.')).toBeTruthy();
        expect(save().disabled).toBe(true);
        set('Repeats', '2');
        await waitFor(() => expect(save().disabled).toBe(false), { timeout: 5000 });
        set('Last day (optional)', '2027-04-10');
        expect(screen.getByText('The last day must not come before the first.')).toBeTruthy();
        // Once, there is no last day to be wrong.
        set('Repeats', '');
        expect(screen.queryByText('The last day must not come before the first.')).toBeNull();
    });

    it('of someone who visits, is entered as the days he is here, which stay put when the first day moves', async () => {
        await open();
        set('Repeats', '2');
        fireEvent.click(radio('Only here on some days'));
        expect(screen.getByText('Choose the days Peter is here.')).toBeTruthy();
        const day = (name: string) => screen.getByRole('button', { name });
        for (const name of ['Friday, April 16', 'Saturday, April 17', 'Wednesday, April 14', 'Wednesday, April 21']) fireEvent.click(day(name));
        fireEvent.click(day('Saturday, April 17'));
        fireEvent.click(day('Saturday, April 17'));
        set('Starting on', '2027-04-15');
        expect(screen.getAllByRole('button', { pressed: true }).map((button) => button.getAttribute('aria-label'))).toEqual(['Friday, April 16', 'Saturday, April 17', 'Wednesday, April 21', 'Wednesday, April 28']);
        await clickSave();
        await waitFor(() => expect(closed).toHaveBeenCalled(), { timeout: 5000 });
        expect(await who(CAT, ['2027-04-14', '2027-04-15', '2027-04-16', '2027-04-17', '2027-04-18', '2027-04-21', '2027-04-23', '2027-04-28', '2027-04-30'])).toEqual([[PETER], [], [PETER], [PETER], [], [PETER], [], [PETER], [PETER]]);
        cleanup();
        // It opens again as it was entered.
        render(<TimeAway memberId={PETER} name="Peter" />);
        fireEvent.click(await screen.findByRole('button', { name: /^Only here Fri and Sat every other week and every Wed, from Thu, Apr 15/ }));
        await screen.findByRole('group', { name: 'Jobs' });
        expect(radio('Only here on some days').getAttribute('aria-checked')).toBe('true');
        expect(screen.getAllByRole('button', { pressed: true })).toHaveLength(4);
    });

    it('leaves the morning jobs of the first day to him when he goes in the afternoon', async () => {
        await device.receive('chores', [{ id: CAT, title: 'Feed the cat', sort_order: 0, exdates: '[]', created_at: '2027-03-01T00:00:00.000Z', timing_mode: 'before_time', timing_time: '08:00' }]);
        await open();
        set('Repeats', '2');
        fireEvent.click(screen.getByRole('switch', { name: 'Peter leaves and comes back in the afternoon' }));
        await clickSave();
        await waitFor(() => expect(closed).toHaveBeenCalled(), { timeout: 5000 });
        expect(await who(CAT, ['2027-04-12', '2027-04-13', '2027-04-19', '2027-04-20'])).toEqual([[PETER], [], [], [PETER]]);
        expect(await who(PAJAMAS, ['2027-04-12', '2027-04-19'])).toEqual([[], [PETER]]);
    });
});

describe('time off that has been repeating', () => {
    const every = (id: string, member: string, more: Record<string, unknown> = {}) => ({ id, family_member_id: member, first_day: '2027-04-02', return_day: '2027-04-09', every_chore: 1, cover_by: GRACE, owes_from: null, repeat_weeks: 2, days_here: '[]', last_day: null, from_afternoon: 0, created_by: CLARE, created_at: '2027-04-01T00:00:00.000Z', ...more });
    beforeEach(async () => {
        await home('2027-04-19');
        await device.receive('time_off', [
            every(uuid(61), PETER),
            // Home when Peter is away, and the other way round.
            every(uuid(62), THOMAS, { first_day: '2027-04-09', return_day: '2027-04-16', cover_by: null }),
            { ...every(uuid(63), PETER, { first_day: '2027-04-10', return_day: '2027-04-12' }), repeat_weeks: null },
        ]);
    });

    it('is listed in Settings with the rest, and can be stopped from today', async () => {
        render(<TimeAway memberId={PETER} name="Peter" />);
        const card = within(screen.getByRole('region', { name: 'Time away' }));
        const entry = await card.findByRole('button', { name: /^Fri to Thu every other week/ });
        expect(entry.textContent).toBe('Fri to Thu every other weekAll jobs');
        expect(card.getByText('Earlier (1)').closest('details')!.textContent).toContain('Sat, Apr 10 to Sun, Apr 11');
        fireEvent.click(entry);
        await screen.findByRole('group', { name: 'Jobs' });
        // Thomas is never away with him.
        expect(Array.from((screen.getByLabelText('Who takes the turns') as HTMLSelectElement).options).map((option) => option.text)).toEqual(['Next in the rotation', 'Clare', 'Thomas', 'Grace', 'Nobody, skip it']);
        fireEvent.click(screen.getByRole('button', { name: 'Remove…' }));
        expect(screen.getByRole('radio', { name: 'Stop from today' }).getAttribute('aria-checked')).toBe('true');
        expect(shown().queryByRole('heading', { name: 'Sun, Apr 18' })).toBeNull();
        expect(shown().getByRole('heading', { name: 'Mon, Apr 19' })).toBeTruthy();
        fireEvent.click(screen.getByRole('radio', { name: 'Remove all of it' }));
        expect(shown().getByRole('heading', { name: 'Sun, Apr 18' })).toBeTruthy();
        fireEvent.click(screen.getByRole('radio', { name: 'Stop from today' }));
        fireEvent.click(screen.getByRole('button', { name: 'Stop from today' }));
        await waitFor(() => expect(who(CAT, ['2027-04-18', '2027-04-19', '2027-04-30'])).resolves.toEqual([[GRACE], [PETER], [PETER]]), { timeout: 5000 });
        await waitFor(() => expect(card.getByText('Earlier (2)')).toBeTruthy(), { timeout: 5000 });
    });

    it('says so when moving its weeks would change some already over', async () => {
        await open({ timeOffId: uuid(61) });
        const warning = /^The days before today change too\./;
        set('Last day (optional)', '2027-06-30');
        expect(screen.queryByText(warning)).toBeNull();
        set('Back on', '2027-04-08');
        expect(screen.getByText(warning)).toBeTruthy();
    });

    it('is said on the form of a chore given to him, with who does it then', async () => {
        const family = [[PETER, 'Peter'], [THOMAS, 'Thomas'], [GRACE, 'Grace']].map(([id, name]) => ({ id: id!, name: name! })) as FamilyMember[];
        const note = (people: string[], rotates = false) => render(<AwayNote assigneeIds={people} rotates={rotates} familyMembers={family} />);
        const alone = note([PETER]);
        expect((await alone.findByText(/Peter is away/)).textContent).toBe('Peter is away every other week from Friday. Grace covers this then. Change');
        alone.unmount();
        const inTurn = note([THOMAS, GRACE], true);
        expect((await inTurn.findByText(/Thomas is away/)).textContent).toBe('Thomas is away every other week from Friday. The next person takes those turns. Change');
        inTurn.unmount();
        const skipped = note([THOMAS]);
        expect((await skipped.findByText(/Thomas is away/)).textContent).toBe('Thomas is away every other week from Friday. Nobody covers this then. Change');
        fireEvent.click(skipped.getByRole('button', { name: 'Change' }));
        await screen.findByRole('group', { name: 'Jobs' });
        expect((screen.getByLabelText('Who is away') as HTMLSelectElement).selectedOptions[0]!.text).toBe('Thomas');
    });
});
