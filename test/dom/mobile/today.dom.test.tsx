// @vitest-environment jsdom

import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Principal } from '@family-organizer/data';
import type { TestDevice } from '@/test/utils/device';
import { openScreenDevice } from '@/test/utils/screen-device';
import { Phone, phoneSession } from '@/test/utils/phone-session';
import { Alert, screen as deviceScreen } from '@/test/utils/react-native';
import { Today } from '../../../mobile/src/powersync/Today';

// The phone's Today tab over a real local database. React Native is stood in for, so this is what the screen says and
// does, and not how it looks.

const router = vi.hoisted(() => ({ push: vi.fn(), navigate: vi.fn() }));
vi.mock('react-native', () => import('@/test/utils/react-native'));
vi.mock('react-native-safe-area-context', async () => ({ SafeAreaView: (await import('@/test/utils/react-native')).View }));
vi.mock('expo-router', () => ({ router }));
vi.mock('@expo/vector-icons/Ionicons', () => ({ default: () => null }));
vi.mock('../../../mobile/src/hooks/usePhotoUri', () => ({ usePhotoUri: () => null }));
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
const [DISHES, LAUNDRY, HENS] = [uuid(11), uuid(12), uuid(13)];
const [READING, FINISHED, CHAPTER, PAGE_ONE, PAGE_TWO, BREAK, PAGE_THREE, ESSAY] = [uuid(31), uuid(32), uuid(33), uuid(34), uuid(35), uuid(36), uuid(37), uuid(38)];
const [DIRECT, EVERYONE] = [uuid(41), uuid(42)];
const TODAY = '2027-03-10';
const YESTERDAY = '2027-03-09';
const at = (day: string, time: string) => new Date(`${day}T${time}`).toISOString();

let device: TestDevice;
async function open(principal: Principal, prepare?: () => Promise<void>) {
    device = await openScreenDevice(principal, { now: `${TODAY}T12:00:00` });
    const created_at = '2027-03-01T00:00:00.000Z';
    await device.receive('settings', [{ id: 'householdTimeZone', value: JSON.stringify(Intl.DateTimeFormat().resolvedOptions().timeZone) }, { id: 'mainCurrency', value: '"USD"' }]);
    await device.receive('unit_definitions', [{ id: uuid(5), code: 'USD', symbol: '$', is_monetary: 1 }, { id: uuid(6), code: 'STARS', symbol: 'stars', is_monetary: 0 }]);
    await device.receive('family_members', [[DANA, 'Dana', 'parent'], [ELI, 'Eli', 'child'], [FAY, 'Fay', 'child']].map(([id, name, role], index) => ({ id, name, role, sort_order: index })));
    const chores: Array<[string, string, string[], Record<string, unknown>]> = [
        [LAUNDRY, 'Laundry', [ELI, FAY], { is_up_for_grabs: 1 }],
        [DISHES, 'Dishes', [ELI], { weight: 2 }],
        [HENS, 'Feed the hens', [FAY], {}],
    ];
    await device.receive('chores', chores.map(([id, title], index) => ({ id, title, sort_order: index, exdates: '[]', hide_from_day_list: 0, created_at })));
    await device.receive('chore_versions', chores.map(([id, , people, more]) => ({
        id: `${id}.2027-03-01`, chore_id: id, effective_from: '2027-03-01', start_date: '2027-03-01', rrule: 'FREQ=DAILY', is_ended: 0, assignee_ids: JSON.stringify(people), rotation_type: 'none', is_joint: 0, is_up_for_grabs: 0,
        reward_type: 'weight', weight: 1, changed_at: created_at, ...more,
    })));

    await device.receive('task_series', [READING, FINISHED].map((id) => ({ id, name: id === READING ? 'Reading' : 'Writing', chore_id: DISHES, family_member_id: ELI, created_at })));
    const task = (id: string, series: string, title: string, sort_order: number, more = {}) => ({ id, task_series_id: series, title, sort_order, is_day_break: 0, workflow_state: 'not_started', created_at, ...more });
    for (const row of [
        task(CHAPTER, READING, 'Chapter one', 0),
        task(PAGE_ONE, READING, 'Page one', 1, { parent_task_id: CHAPTER, workflow_state: 'in_progress' }),
        task(PAGE_TWO, READING, 'Page two', 2, { parent_task_id: CHAPTER }),
        task(BREAK, READING, '', 3, { is_day_break: 1 }),
        task(PAGE_THREE, READING, 'Page three', 4),
        // Finished last week, with feedback nobody has answered.
        task(ESSAY, FINISHED, 'Essay', 0, { workflow_state: 'done', completed_on: '2027-03-03' }),
    ]) await device.receive('tasks', [row]);
    const update = (id: number, task_id: string, more: Record<string, unknown>) => ({ id: uuid(id), task_id, from_state: 'not_started', to_state: 'in_progress', is_draft: 0, scheduled_for: TODAY, ...more });
    for (const row of [
        update(51, PAGE_ONE, { actor_id: ELI, note: 'Halfway there', created_at: '2027-03-09T10:00:00.000Z' }),
        update(52, ESSAY, { actor_id: ELI, note: 'Here it is', created_at: '2027-03-03T10:00:00.000Z' }),
        update(53, ESSAY, { actor_id: DANA, reply_to_id: uuid(52), note: 'Lovely', created_at: '2027-03-04T10:00:00.000Z' }),
    ]) await device.receive('task_updates', [row]);

    await device.receive('message_threads', [
        { id: DIRECT, thread_type: 'direct', title: 'Direct message', latest_message_at: '2027-03-10T09:00:00.000Z', latest_message_preview: 'Dentist at four', created_at },
        { id: EVERYONE, thread_type: 'family', title: 'Household', latest_message_at: '2027-03-08T09:00:00.000Z', latest_message_preview: 'Read already', created_at },
    ]);
    await device.receive('message_thread_members', [[DIRECT, ELI, '2027-03-09T09:00:00.000Z'], [DIRECT, DANA, '2027-03-10T09:00:00.000Z'], [EVERYONE, ELI, '2027-03-09T09:00:00.000Z'], [EVERYONE, FAY, null]].map(([thread, member, read]) => ({
        id: `${thread}.${member}`, thread_id: thread, family_member_id: member, last_read_at: read, is_archived: 0,
    })));

    const event = (n: number, title: string, more: Record<string, unknown>) => ({ id: uuid(n), title, status: 'confirmed', created_at, ...more });
    for (const row of [
        event(61, 'Swimming', { starts_at: at('2027-03-11', '15:00:00'), ends_at: at('2027-03-11', '16:00:00') }),
        event(62, 'Spring trip', { start_date: '2027-03-08', end_date: '2027-03-12' }),
        // Its last day was yesterday: an all-day event ends on the day after it.
        event(63, 'Book fair', { start_date: YESTERDAY, end_date: TODAY }),
        event(64, 'Fay’s recital', { start_date: '2027-03-12', end_date: '2027-03-13' }),
        event(65, 'Taken off the other calendar', { start_date: '2027-03-12', end_date: '2027-03-13', source_type: 'apple-caldav', source_sync_status: 'deleted-remote' }),
        event(66, 'Far off', { start_date: '2027-05-01', end_date: '2027-05-02' }),
        // Every Thursday since January, until the end of March, less one.
        event(67, 'Choir', { starts_at: at('2027-01-07', '17:00:00'), ends_at: at('2027-01-07', '18:00:00'), rrule: 'FREQ=WEEKLY;UNTIL=20270326', exdates: JSON.stringify([at('2027-03-18', '17:00:00')]) }),
    ]) await device.receive('calendar_items', [row]);
    await device.receive('calendar_item_members', [{ id: `${uuid(64)}.${FAY}`, calendar_item_id: uuid(64), family_member_id: FAY }, { id: `${uuid(61)}.${ELI}`, calendar_item_id: uuid(61), family_member_id: ELI }]);

    await device.receive('allowance_envelopes', [[71, ELI], [72, ELI], [73, FAY]].map(([n, member]) => ({ id: uuid(n as number), family_member_id: member, name: `Envelope ${n}` })));
    await device.receive('envelope_balances', [[71, 'USD', 5], [71, 'STARS', 3], [72, 'USD', 7.5], [73, 'USD', 100]].map(([n, currency, amount]) => ({ id: `${uuid(n as number)}.${currency}`, envelope_id: uuid(n as number), currency, amount })));

    await prepare?.();
    render(<Phone manager={phoneSession(device, principal)}><Today /></Phone>);
    await screen.findByText(/left/, { selector: '[data-testid="today-chores"] *' });
    await waitFor(() => {
        for (const card of ['tasks', 'calendar']) expect(within(screen.getByTestId(`today-${card}`)).queryByText('Loading…')).toBeNull();
    });
}
const eli: Principal = { type: 'kid', familyMemberId: ELI };
const dana: Principal = { type: 'parent', familyMemberId: DANA };
const nobody: Principal = { type: 'kid', familyMemberId: null } as Principal;

const mark = (chore: string) => screen.getByTestId(`q-chore-toggle-${chore}`);
const press = (element: HTMLElement) => act(async () => void fireEvent.click(element));
const card = (name: string) => within(screen.getByTestId(`today-${name}`));
const completions = () => device.rows('SELECT chore_id, completed_by, marked_by, date_due, completed_at FROM chore_completions ORDER BY chore_id');
const chosen = () => router.navigate.mock.lastCall![0];
async function view(name: string) {
    await press(screen.getByTestId('dashboard-member-switcher'));
    await press(await screen.findByRole('button', { name: `View ${name}'s dashboard` }));
}

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TODAY}T12:00:00`) }));
afterEach(async () => {
    cleanup();
    Object.assign(deviceScreen, { width: 393, height: 852 });
    vi.useRealTimers();
    await device.close();
});

describe('the Today tab on the phone', () => {
    it('sums up a kid’s own day', async () => {
        await open(eli);
        expect(screen.getByText('Eli\'s Day')).toBeInTheDocument();
        expect(await screen.findByText('2 chores left · 1 message unread · 2 tasks to do · 1 response with new feedback')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'XP: 0 of 3' })).toBeInTheDocument();
        expect(await screen.findByText('$12.50 · 3 stars')).toBeInTheDocument();
        // By title.
        expect(card('chores').getAllByRole('button', { name: /^Complete/ }).map((row) => row.getAttribute('aria-label'))).toEqual(['Complete Dishes', 'Complete Laundry']);
    });

    it('shows a sitting pulled forward to today, though the chore is not due', async () => {
        // The tenth is a Wednesday.
        const mondays = async () => {
            await device.receive('chore_versions', [{ id: `${DISHES}.2027-03-02`, chore_id: DISHES, effective_from: '2027-03-02', rrule: 'FREQ=WEEKLY;BYDAY=MO', start_date: '2027-03-02', is_ended: 0, assignee_ids: JSON.stringify([ELI]), rotation_type: 'none', is_joint: 0, is_up_for_grabs: 0, reward_type: 'weight', weight: 2, changed_at: '2027-03-02T00:00:00.000Z' }]);
            for (const id of [CHAPTER, PAGE_ONE, PAGE_TWO]) await device.receive('tasks', [{ id, task_series_id: READING, title: id, sort_order: 0, is_day_break: 0, workflow_state: 'done', completed_on: TODAY, created_at: '2027-03-01T00:00:00.000Z' }]);
        };
        await open(eli, mondays);
        expect(card('tasks').queryByText('Reading')).toBeNull();
        await act(async () => void (await device.receive('task_series', [{ id: READING, name: 'Reading', chore_id: DISHES, family_member_id: ELI, pull_forward_count: 2, pulled_forward_on: TODAY, created_at: '2027-03-01T00:00:00.000Z' }])));
        expect(await card('tasks').findByText('Page three')).toBeInTheDocument();
    });

    it('shows the tasks of the next sitting under their heading, and not a series that is finished', async () => {
        await open(eli);
        const tasks = card('tasks');
        expect(tasks.getByText('Reading')).toBeInTheDocument();
        expect(tasks.getAllByText('Chapter one')).toHaveLength(1);
        expect(tasks.getByText('Halfway there')).toBeInTheDocument();
        expect(tasks.getByText('In progress')).toBeInTheDocument();
        expect(tasks.queryByText('Page three')).toBeNull();
        expect(tasks.queryByText('Writing')).toBeNull();
        await press(tasks.getByText('Page two'));
        expect(chosen()).toEqual({ pathname: '/tasks', params: { scrollToSeriesId: READING, scrollToTaskId: PAGE_TWO, memberId: ELI } });
        // The finished series still leads to its feedback.
        await press(screen.getByRole('button', { name: '1 response with new feedback' }));
        expect(router.push).toHaveBeenLastCalledWith({ pathname: '/task-series/series', params: { seriesId: FINISHED, date: TODAY, memberId: ELI } });
    });

    it('lists what is coming up for them and for everyone', async () => {
        await open(eli);
        const calendar = card('calendar');
        expect(calendar.getByText('4 events')).toBeInTheDocument();
        expect(calendar.getByText('Mon, Mar 8 to Thu, Mar 11 · All day · Family')).toBeInTheDocument();
        expect(calendar.getByText(/^Thu, Mar 11, 3:00/)).toBeInTheDocument();
        expect(calendar.getAllByText('Choir')).toHaveLength(2);
        expect(calendar.getByText(/^Thu, Mar 11, 5:00/)).toBeInTheDocument();
        expect(calendar.getByText(/^Thu, Mar 25, 5:00/)).toBeInTheDocument();
        for (const missing of ['Book fair', 'Fay’s recital', 'Taken off the other calendar', 'Far off']) expect(calendar.queryByText(missing)).toBeNull();
    });

    it('names an unread thread by who is in it, and leads to it', async () => {
        await open(eli);
        const messages = card('messages');
        expect(messages.getByText('Dana')).toBeInTheDocument();
        expect(messages.queryByText('Read already')).toBeNull();
        await press(messages.getByText('Dentist at four'));
        expect(chosen()).toEqual({ pathname: '/messages', params: { threadId: DIRECT } });
    });

    it('checks a chore off and undoes it', async () => {
        await open(eli);
        await press(mark(DISHES));
        expect(await card('chores').findByText('1 left · 1 done')).toBeInTheDocument();
        expect(card('chores').getByText('Finished')).toBeInTheDocument();
        expect(await completions()).toMatchObject([{ chore_id: DISHES, completed_by: ELI, date_due: TODAY }]);
        await press(screen.getByRole('button', { name: 'Undo Dishes' }));
        expect(await card('chores').findByText('2 left')).toBeInTheDocument();
        expect(await completions()).toMatchObject([{ completed_at: null }]);
    });

    it('shows someone else’s day, and does not count a chore already claimed', async () => {
        await open(eli);
        await press(mark(LAUNDRY));
        await view('Fay');
        expect(screen.getByText('Fay\'s Day')).toBeInTheDocument();
        expect(await card('chores').findByText('1 left')).toBeInTheDocument();
        expect(mark(LAUNDRY)).toHaveAttribute('aria-disabled', 'true');
        await press(mark(HENS));
        await waitFor(async () => expect(await completions()).toMatchObject([{ chore_id: LAUNDRY }, { chore_id: HENS, completed_by: FAY, marked_by: ELI }]));
    });

    it('leaves a past day to a parent', async () => {
        await open(eli);
        await press(screen.getByTestId('dashboard-date-picker'));
        await press(screen.getByTestId(`dashboard-date-chip-${YESTERDAY}`));
        expect(await screen.findByText('Only a parent can change a past day.')).toBeInTheDocument();
        await press(mark(DISHES));
        expect(await completions()).toEqual([]);
        // Yesterday was the last day of the fair.
        expect(card('calendar').getByText('Book fair')).toBeInTheDocument();
    });

    it('asks for a name with nobody logged in, and keeps messages for a login', async () => {
        await open(nobody);
        expect(screen.queryByText(/unread/)).toBeNull();
        expect(card('messages').getByText('Log in to see messages')).toBeInTheDocument();
        await view('Eli');
        await press(mark(DISHES));
        await press(await screen.findByTestId(`ask-who-${FAY}`));
        await waitFor(async () => expect(await completions()).toMatchObject([{ chore_id: DISHES, completed_by: ELI, marked_by: FAY }]));
        expect(screen.getByText('Eli\'s Day')).toBeInTheDocument();
    });

    it('tells a declined checkoff under its chore, and leads to one that is not here', async () => {
        await open(eli);
        const claimed = async (n: number, chore: string, day: string) => {
            await device.receive('chore_completions', [{ id: uuid(n), chore_id: chore, completed_by: FAY, date_due: day, completed_at: at(day, '10:21:00') }]);
            await device.receive('write_refusals', [{ id: uuid(n + 1), family_member_id: ELI, mutation: 'completeChore', reason: 'already_claimed', table_name: 'chore_completions', row_id: uuid(n), refused_at: at(TODAY, '11:00:00') }]);
        };
        await act(() => claimed(81, LAUNDRY, TODAY));
        expect(await card('chores').findByText(/^Fay claimed it first, at 10:21/)).toBeInTheDocument();
        expect(screen.queryByTestId('declined-pointer')).toBeNull();
        await act(() => claimed(83, LAUNDRY, YESTERDAY));
        await press(await screen.findByTestId('declined-pointer'));
        expect(chosen()).toBe('/chores');
        await press(screen.getByTestId(`dismiss-${uuid(82)}`));
        await waitFor(() => expect(card('chores').queryByText('Your checkoff was declined')).toBeNull());
    });

    it('puts its four cards on one screen where there is room', async () => {
        Object.assign(deviceScreen, { width: 1024, height: 700 });
        await open(dana);
        expect(['chores', 'tasks', 'messages', 'calendar'].map((name) => screen.getByTestId(`today-${name}`))).toHaveLength(4);
        expect(card('chores').getByText('No chores today')).toBeInTheDocument();
        expect(card('messages').getByText('All caught up')).toBeInTheDocument();
        expect(Alert.alert).not.toHaveBeenCalled();
    });
});
