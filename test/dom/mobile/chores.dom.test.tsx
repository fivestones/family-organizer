// @vitest-environment jsdom

import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Principal } from '@family-organizer/data';
import type { TestDevice } from '@/test/utils/device';
import { openScreenDevice } from '@/test/utils/screen-device';
import { Phone, phoneSession } from '@/test/utils/phone-session';
import { Alert, placed, scrollTo } from '@/test/utils/react-native';
import { Chores } from '../../../mobile/src/powersync/Chores';

// The phone's Chores tab over a real local database. React Native is stood in for, so this is what the screen says and
// does, and not how it looks.

const { router, params } = vi.hoisted(() => ({
    router: { push: vi.fn(), navigate: vi.fn(), setParams: vi.fn() },
    params: { current: {} as Record<string, unknown> },
}));
vi.mock('react-native', () => import('@/test/utils/react-native'));
vi.mock('react-native-safe-area-context', async () => ({ SafeAreaView: (await import('@/test/utils/react-native')).View }));
vi.mock('expo-router', async () => {
    const { useEffect } = await import('react');
    return { router, useLocalSearchParams: () => params.current, useFocusEffect: (effect: () => (() => void) | undefined) => useEffect(effect, [effect]) };
});
vi.mock('react-native-reanimated', async () => {
    const { View } = await import('@/test/utils/react-native');
    const same = (value: unknown) => value;
    return { default: { View }, FadeIn: { duration: same }, FadeOut: { duration: same } };
});
vi.mock('@expo/vector-icons/Ionicons', () => ({ default: () => null }));
vi.mock('../../../mobile/src/components/AvatarPhotoImage', () => ({ AvatarPhotoImage: ({ fallback }: any) => fallback }));
vi.mock('../../../mobile/src/providers/NetworkStatusProvider', () => ({ useNetworkStatus: () => ({ isOnline: true, isOffline: false }) }));
vi.mock('../../../mobile/src/providers/DeviceSessionProvider', () => ({ useDeviceSession: () => ({ clearDeviceSession: vi.fn() }) }));
vi.mock('../../../mobile/src/lib/server-url', () => ({ getServerUrl: () => 'https://family.test' }));
vi.mock('../../../mobile/src/theme/ThemeProvider', async () => {
    const { getThemeColors } = await import('../../../mobile/src/theme/tokens');
    return { useAppTheme: () => ({ colors: getThemeColors('classic'), themeName: 'classic' }) };
});

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [DANA, ELI, FAY] = [uuid(1), uuid(2), uuid(3)];
const [DISHES, LAUNDRY, TEETH, HENS] = [uuid(11), uuid(12), uuid(13), uuid(14)];
const [BEDTIME, SERIES] = [uuid(21), uuid(31)];
const TODAY = '2027-03-10';
const TOMORROW = '2027-03-11';
const YESTERDAY = '2027-03-09';

let device: TestDevice;
async function open(principal: Principal, { frozen = false, asked = {}, prepare = async () => {} }: { frozen?: boolean; asked?: Record<string, string>; prepare?: () => Promise<void> } = {}) {
    params.current = asked;
    device = await openScreenDevice(principal, { now: `${TODAY}T12:00:00` });
    await device.receive('settings', [{ id: 'householdTimeZone', value: JSON.stringify(Intl.DateTimeFormat().resolvedOptions().timeZone) }]);
    await device.receive('family_members', [[DANA, 'Dana', 'parent'], [ELI, 'Eli', 'child'], [FAY, 'Fay', 'child']].map(([id, name, role], index) => ({ id, name, role, sort_order: index })));
    const chores: Array<[string, string, string[], Record<string, unknown>]> = [
        [DISHES, 'Dishes', [ELI], { weight: 2 }],
        [LAUNDRY, 'Laundry', [ELI, FAY], { is_up_for_grabs: 1 }],
        [TEETH, 'Brush teeth', [ELI], { weight: 1 }],
        [HENS, 'Feed the hens', [FAY], {}],
    ];
    await device.receive('chores', chores.map(([id, title], index) => ({ id, title, sort_order: index, exdates: '[]', hide_from_day_list: id === TEETH ? 1 : 0, created_at: '2027-03-01T00:00:00.000Z' })));
    await device.receive('chore_versions', chores.map(([id, , people, more]) => ({
        id: `${id}.2027-03-01`, chore_id: id, effective_from: '2027-03-01', start_date: '2027-03-01', rrule: 'FREQ=DAILY', is_ended: 0, assignee_ids: JSON.stringify(people), rotation_type: 'none', is_joint: 0, is_up_for_grabs: 0,
        reward_type: 'weight', weight: 1, changed_at: '2027-03-01T00:00:00.000Z', ...more,
    })));
    await device.receive('routines', [{ id: BEDTIME, name: 'Bedtime', on_step_overrun: 'wait', sort_order: 0, created_at: '2027-03-01T00:00:00.000Z' }]);
    await device.receive('routine_steps', [{ id: `${BEDTIME}.${TEETH}`, routine_id: BEDTIME, chore_id: TEETH, position: 0 }]);
    await device.receive('task_series', [{ id: SERIES, name: 'Reading', chore_id: DISHES, created_at: '2027-03-01T00:00:00.000Z' }]);
    await prepare();
    render(<Phone manager={phoneSession(device, principal)} frozen={frozen}><Chores /></Phone>);
    await screen.findByText(/scheduled •/);
}
const eli: Principal = { type: 'kid', familyMemberId: ELI };
const dana: Principal = { type: 'parent', familyMemberId: DANA };
const nobody: Principal = { type: 'kid', familyMemberId: null } as Principal;

const mark = (chore: string, member: string) => screen.getByTestId(`chore-toggle-${chore}-${member}`);
const press = (element: HTMLElement) => act(async () => void fireEvent.click(element));
const completions = () => device.rows('SELECT chore_id, completed_by, marked_by, date_due, completed_at FROM chore_completions ORDER BY chore_id');
/** Presses a button of what was last asked. */
const answer = (label: string) => act(async () => Alert.alert.mock.calls.at(-1)![2].find((button: { text: string }) => button.text === label).onPress());
async function goTo(day: string) {
    await press(screen.getByTestId('chores-date-picker'));
    await press(screen.getByTestId(`chores-date-chip-${day}`));
    await screen.findByText(/scheduled •/);
}
async function view(name: string) {
    await press(screen.getByTestId('chores-member-switcher'));
    await press(screen.getByRole('button', { name: `View ${name}'s chores` }));
}

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TODAY}T12:00:00`) }));
afterEach(async () => {
    cleanup();
    placed.clear();
    vi.useRealTimers();
    await device.close();
});

describe('the Chores tab on the phone', () => {
    it('shows a kid their own day, with a routine’s steps folded into its row', async () => {
        await open(eli);
        expect(screen.getByText('Eli\'s chores')).toBeInTheDocument();
        expect(screen.getByText('2 left · 0 done · 2 scheduled')).toBeInTheDocument();
        expect(screen.getByText('Dishes')).toBeInTheDocument();
        expect(screen.queryByText('Brush teeth')).toBeNull();
        expect(screen.queryByText('Feed the hens')).toBeNull();
        expect(screen.getByRole('button', { name: 'Bedtime, 0 of 1 done. Open the countdown.' })).toBeInTheDocument();
        // Dishes, the laundry nobody has claimed, and the step folded away.
        expect(screen.getByText('0/4')).toBeInTheDocument();
        await press(screen.getByRole('button', { name: 'View tasks for Dishes' }));
        expect(router.navigate).toHaveBeenCalledWith({ pathname: '/tasks', params: { scrollToSeriesId: SERIES, memberId: ELI } });
    });

    it('says nothing on a chore of doing its next tasks early until that can be done, and then does it there', async () => {
        const task = (n: number, more = {}) => ({ id: uuid(70 + n), task_series_id: SERIES, title: `Page ${n}`, sort_order: n, is_day_break: 0, workflow_state: 'not_started', last_active_state: 'not_started', created_at: '2027-03-01T00:00:00.000Z', ...more });
        const series = (more = {}) => ({ id: SERIES, name: 'Reading', chore_id: DISHES, family_member_id: ELI, work_ahead_allowed: 1, pull_forward_count: 0, created_at: '2027-03-01T00:00:00.000Z', ...more });
        await open(eli);
        const onDishes = () => within(screen.getByTestId(`chore-card-${DISHES}`)).queryByTestId(`pull-forward-${SERIES}`);
        await device.receive('tasks', [task(1), task(2, { is_day_break: 1 }), task(3)]);
        await device.receive('task_series', [series()]);
        expect(onDishes()).toBeNull();
        await device.receive('tasks', [task(1, { workflow_state: 'done', completed_on: TODAY })]);
        await waitFor(() => expect(onDishes()).toBeInTheDocument());
        await goTo(TOMORROW);
        expect(onDishes()).toBeNull();
        await goTo(TODAY);
        await press(within(onDishes()!).getByRole('button', { name: 'Do tomorrow’s tasks today' }));
        expect(await screen.findByText('Tomorrow’s tasks are part of today now.')).toBeInTheDocument();
        expect(await device.rows(`SELECT pull_forward_count FROM task_series`)).toEqual([{ pull_forward_count: 1 }]);
        // Where a parent has not allowed it, there is never a word of it.
        await device.receive('task_series', [series({ work_ahead_allowed: 0 })]);
        await waitFor(() => expect(onDishes()).toBeNull());
    });

    it('marks a chore done, and not done again', async () => {
        await open(eli);
        await press(mark(DISHES, ELI));
        await waitFor(() => expect(mark(DISHES, ELI)).toHaveTextContent('Done'));
        expect(screen.getByText('1 left · 1 done · 2 scheduled')).toBeInTheDocument();
        expect(await completions()).toMatchObject([{ chore_id: DISHES, completed_by: ELI, marked_by: null, date_due: TODAY }]);
        await press(mark(DISHES, ELI));
        await waitFor(() => expect(mark(DISHES, ELI)).toHaveTextContent('Mark'));
        expect(await completions()).toMatchObject([{ chore_id: DISHES, completed_at: null }]);
    });

    it('says who recorded a chore for someone else, and who claimed one up for grabs', async () => {
        await open(eli);
        await press(mark(LAUNDRY, ELI));
        await view('Fay');
        expect(await screen.findByText('Completed today by Eli')).toBeInTheDocument();
        expect(screen.getByText('Already claimed')).toBeInTheDocument();
        await press(mark(LAUNDRY, FAY));
        await press(mark(HENS, FAY));
        expect(await screen.findByText(/^Done • .+ • Recorded by Eli$/)).toBeInTheDocument();
        expect(await completions()).toMatchObject([{ chore_id: LAUNDRY, completed_by: ELI }, { chore_id: HENS, completed_by: FAY, marked_by: ELI }]);
    });

    it('asks before marking a chore for a day to come, and leaves a past day to a parent', async () => {
        await open(eli);
        await goTo(TOMORROW);
        await press(mark(DISHES, ELI));
        expect(Alert.alert).toHaveBeenLastCalledWith('Mark ahead of schedule?', expect.stringContaining('No payday covers this date yet.'), expect.anything(), expect.anything());
        await answer('Cancel');
        expect(await completions()).toEqual([]);
        await press(mark(DISHES, ELI));
        await answer('Mark early');
        await waitFor(() => expect(mark(DISHES, ELI)).toHaveTextContent('Done'));
        expect(await completions()).toMatchObject([{ chore_id: DISHES, date_due: TOMORROW }]);

        await goTo(YESTERDAY);
        expect(screen.getByText('Only a parent can change a past day.')).toBeInTheDocument();
        await press(mark(DISHES, ELI));
        expect(await completions()).toHaveLength(1);
    });

    it('lets a parent mark everything on a past day done at once', async () => {
        await open(dana);
        await view('Eli');
        await goTo(YESTERDAY);
        await press(screen.getByTestId('chores-mark-visible-done-button'));
        await answer('Mark Done');
        await waitFor(() => expect(screen.getByText('0 left · 2 done · 2 scheduled')).toBeInTheDocument());
        expect(await completions()).toMatchObject([DISHES, LAUNDRY].map((chore_id) => ({ chore_id, completed_by: ELI, marked_by: DANA, date_due: YESTERDAY })));
    });

    it('asks for a name with nobody logged in, keeps it, and keeps the day and the person on the screen', async () => {
        await open(nobody);
        await view('Fay');
        await press(mark(HENS, FAY));
        const names = within(screen.getByRole('dialog'));
        expect(names.getByText('Feed the hens is Fay’s chore.')).toBeInTheDocument();
        await press(names.getByRole('button', { name: 'Eli' }));
        expect(await screen.findByText(/Recorded by Eli$/)).toBeInTheDocument();
        expect(screen.getByText('Fay\'s chores')).toBeInTheDocument();
        expect(screen.getByText('Eli is checking off chores')).toBeInTheDocument();

        await goTo(TOMORROW);
        await press(mark(HENS, FAY));
        expect(Alert.alert).toHaveBeenLastCalledWith('Login required', expect.any(String), expect.anything(), expect.anything());
        await answer('Cancel');
        await press(screen.getByTestId(`checking-off-${FAY}`));
        expect(screen.getByRole('button', { name: /^Selected date: Thursday, March 11/ })).toBeInTheDocument();
        expect(await completions()).toHaveLength(1);
    });

    it('changes nothing while the server takes no changes', async () => {
        await open(eli, { frozen: true });
        await press(mark(DISHES, ELI));
        expect(await completions()).toEqual([]);
    });

    describe('a checkoff the server declined', () => {
        const LOST = uuid(41);
        const claim = uuid(61);
        async function decline(dueOn = TODAY, row: Record<string, unknown> = {}) {
            await act(async () => {
                await device.receive('chore_completions', [{ id: claim, chore_id: LAUNDRY, completed_by: FAY, date_due: dueOn, completed_at: new Date(`${dueOn}T10:21:00`).toISOString(), not_done: 0 }]);
                await device.receive('write_refusals', [{ id: LOST, mutation: 'completeChore', reason: 'already_claimed', table_name: 'chore_completions', row_id: claim, refused_at: `${dueOn}T11:00:00.000Z`, family_member_id: ELI, ...row }]);
            });
        }
        const card = () => within(screen.getByText('Laundry').closest<HTMLElement>('[data-testid^="chore-card-"]')!);

        it('is told on the chore’s own card, with who has it, until it is dismissed', async () => {
            await open(eli);
            await decline();
            expect(await screen.findByText('Your checkoff was declined')).toBeInTheDocument();
            expect(card().getByText('Your checkoff was declined')).toBeInTheDocument();
            expect(card().getByText(/^Fay claimed it first, at 10:21\sAM\.$/)).toBeInTheDocument();
            expect(card().queryByText('Completed today by Fay')).toBeNull();
            expect(screen.queryByTestId('declined-pointer')).toBeNull();
            await press(screen.getByRole('button', { name: 'Dismiss the message about Laundry' }));
            await waitFor(() => expect(screen.queryByText('Your checkoff was declined')).toBeNull());
            expect(card().getByText('Completed today by Fay')).toBeInTheDocument();
        });

        it('is led to while its card is scrolled out of sight', async () => {
            placed.set('chores-list', [200, 500]).set(`declined-${LAUNDRY}`, [900, 60]);
            await open(eli);
            await decline();
            const pointer = await screen.findByRole('button', { name: 'Laundry: checkoff declined. Show it.' });
            await press(pointer);
            expect(scrollTo).toHaveBeenLastCalledWith({ y: 450, animated: true });
            placed.set(`declined-${LAUNDRY}`, [450, 60]);
            fireEvent.scroll(screen.getByTestId('chores-scroll'));
            await waitFor(() => expect(screen.queryByTestId('declined-pointer')).toBeNull());
        });

        it('is led to on another day and in another list', async () => {
            await open(eli);
            await decline(YESTERDAY);
            await view('Dana');
            await press(await screen.findByRole('button', { name: 'Laundry, Tue, Mar 9: checkoff declined. Show it.' }));
            expect(await screen.findByText('Your checkoff was declined')).toBeInTheDocument();
            expect(screen.getByText('Eli\'s chores')).toBeInTheDocument();
            expect(screen.getByRole('button', { name: /^Selected date: Tuesday, March 9/ })).toBeInTheDocument();
        });

        it('is told above the list when nothing here says which chore it was', async () => {
            await open(eli);
            await decline(TODAY, { row_id: uuid(99), reason: 'not_allowed' });
            expect(await screen.findByText('Your checkoff was declined. Only a parent can make that change.')).toBeInTheDocument();
        });
    });

    it('says when the day has been paid', async () => {
        await open(dana);
        await device.receive('allowance_settlements', [{ id: uuid(51), family_member_id: ELI, period_start: '2027-03-08', period_end: TODAY, revision: 1, outcome: 'paid' }]);
        await view('Eli');
        await press(mark(DISHES, ELI));
        expect(await screen.findByText('Wednesday, March 10 is already paid. This will show as a correction at the next payday.')).toBeInTheDocument();
    });

    it('shows a chore that was called off, which only a parent can put back', async () => {
        await open(dana);
        await act(() => device.receive('chore_skips', [{ id: `${DISHES}.${TODAY}`, chore_id: DISHES, day: TODAY, entered_on: TODAY, reason: 'Birthday' }]));
        await view('Eli');
        await press(await screen.findByRole('button', { name: /Dishes is off today/ }));
        expect(screen.getByText('Birthday')).toBeInTheDocument();
        await press(screen.getByRole('button', { name: 'Put back Dishes' }));
        await waitFor(() => expect(mark(DISHES, ELI)).toHaveTextContent('Mark'));
        expect(await device.rows('SELECT id FROM chore_skips')).toEqual([]);
    });

    describe('what is said about a chore', () => {
        const [THREAD, QUESTION] = [uuid(41), uuid(42)];
        const today = `chore_on:${DISHES}.${TODAY}`;

        it('is behind its name, and counted beside it once there is any', async () => {
            await open(eli, {
                prepare: async () => {
                    await device.receive('message_threads', [{ id: THREAD, thread_type: 'direct', created_at: '2027-03-01T00:00:00.000Z', latest_message_at: '2027-03-10T08:00:00.000Z' }]);
                    await device.receive('message_thread_members', [DANA, ELI].map((person) => ({ id: `${THREAD}.${person}`, thread_id: THREAD, family_member_id: person, member_role: 'member', notification_level: 'all', is_archived: 0, joined_at: '2027-03-01T00:00:00.000Z' })));
                    await device.receive('messages', [{ id: QUESTION, thread_id: THREAD, author_id: DANA, body: 'Pots too, please', importance: 'normal', is_system: 0, created_at: '2027-03-10T08:00:00.000Z', about: today, about_name: 'Dishes', about_within: JSON.stringify([`chore:${DISHES}`, 'all:chores']) }]);
                },
            });
            await press(screen.getByRole('button', { name: 'Open Dishes' }));
            const about = { address: today, name: 'Dishes', within: `chore:${DISHES} all:chores` };
            expect(router.push).toHaveBeenLastCalledWith({ pathname: '/about', params: { ...about, discuss: '' } });
            await press(await screen.findByRole('button', { name: '1 message about Dishes' }));
            expect(router.push).toHaveBeenLastCalledWith({ pathname: '/about', params: { ...about, discuss: '1' } });
            expect(screen.queryByRole('button', { name: /about Laundry$/ })).toBeNull();
        });

        it('leads to the chore on its day, in the list of someone who has it, and back', async () => {
            await open(eli, { asked: { at: `chore_on:${HENS}.${TOMORROW}`, backTo: 'messages' } });
            // Eli’s day was up, and the hens are Fay’s.
            const lit = await screen.findByTestId('pointed-out');
            expect(screen.getByTestId(`chore-card-${HENS}`)).toContainElement(lit);
            expect(screen.getByText("Fay's chores")).toBeInTheDocument();
            expect(screen.getByTestId('chores-date-picker')).toHaveTextContent('Thu, Mar 11');
            expect(router.setParams).toHaveBeenCalledWith({ at: undefined, backTo: undefined });
            expect(scrollTo).toHaveBeenCalled();
            await waitFor(() => expect(screen.queryByTestId('pointed-out')).toBeNull(), { timeout: 3000 });
            // Once: going to another day and back is only that.
            await goTo(TODAY);
            await goTo(TOMORROW);
            await act(async () => void (await new Promise((after) => setTimeout(after, 500))));
            expect(screen.queryByTestId('pointed-out')).toBeNull();
            await press(screen.getByRole('button', { name: 'Back to Messages' }));
            expect(router.navigate).toHaveBeenLastCalledWith('/messages');
        });

        it('leads to the row of the routine that a step is folded into', async () => {
            await open(eli, { asked: { at: `chore:${TEETH}` } });
            const lit = await screen.findByTestId('pointed-out');
            expect(screen.getByTestId(`chores-routine-${BEDTIME}`).parentElement).toContainElement(lit);
            expect(screen.queryByRole('button', { name: /^Back to/ })).toBeNull();
        });
    });

    it('saves how a person likes their list', async () => {
        await open(eli);
        await press(screen.getByTestId('chores-view-settings-button'));
        await press(screen.getByTestId('chores-view-toggle-descriptions'));
        await waitFor(async () => expect(await device.rows('SELECT view_show_chore_descriptions FROM family_members WHERE id = ?', [ELI])).toEqual([{ view_show_chore_descriptions: 0 }]));
    });
});
