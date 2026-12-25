// @vitest-environment jsdom

import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Principal } from '@family-organizer/data';
import type { TestDevice } from '@/test/utils/device';
import { openScreenDevice } from '@/test/utils/screen-device';
import { Phone, phoneSession } from '@/test/utils/phone-session';
import { Alert } from '@/test/utils/react-native';
import { Countdown } from '../../../mobile/src/powersync/Countdown';

// The phone's countdown over a real local database. React Native is stood in for, so this is what the screen says and
// does, and not how it looks. The clock stands still unless a test moves it.

const router = vi.hoisted(() => ({ push: vi.fn(), navigate: vi.fn(), back: vi.fn() }));
vi.mock('react-native', () => import('@/test/utils/react-native'));
vi.mock('react-native-safe-area-context', async () => ({ SafeAreaView: (await import('@/test/utils/react-native')).View }));
vi.mock('expo-router', () => ({ router }));
vi.mock('expo-haptics', () => ({ notificationAsync: vi.fn(async () => undefined), NotificationFeedbackType: { Success: 'success' } }));
vi.mock('@expo/vector-icons/Ionicons', () => ({ default: () => null }));
vi.mock('../../../mobile/src/components/AvatarPhotoImage', () => ({ AvatarPhotoImage: ({ fallback }: any) => fallback }));
vi.mock('../../../mobile/src/providers/DeviceSessionProvider', () => ({ useDeviceSession: () => ({ clearDeviceSession: vi.fn() }) }));
vi.mock('../../../mobile/src/lib/server-url', () => ({ getServerUrl: () => 'https://family.test' }));
vi.mock('../../../mobile/src/theme/ThemeProvider', async () => {
    const { getThemeColors } = await import('../../../mobile/src/theme/tokens');
    const colors = getThemeColors('classic');
    return { useAppTheme: () => ({ colors, themeName: 'classic' }) };
});

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [DANA, ELI, FAY] = [uuid(1), uuid(2), uuid(3)];
const [DISHES, LAUNDRY, TEETH, HENS] = [uuid(11), uuid(12), uuid(13), uuid(14)];
const BEDTIME = uuid(21);
const TODAY = '2027-03-10';
const YESTERDAY = '2027-03-09';
const at = (time: string, day = TODAY) => new Date(`${day}T${time}`);

let device: TestDevice;
async function open(principal: Principal, { frozen = false, runs = [] as Array<Record<string, unknown>>, laundry = {} } = {}) {
    device = await openScreenDevice(principal, { now: `${TODAY}T12:00:00` });
    await device.receive('settings', [{ id: 'householdTimeZone', value: JSON.stringify(Intl.DateTimeFormat().resolvedOptions().timeZone) }]);
    await device.receive('family_members', [[DANA, 'Dana', 'parent'], [ELI, 'Eli', 'child'], [FAY, 'Fay', 'child']].map(([id, name, role], index) => ({ id, name, role, sort_order: index })));
    const chores: Array<[string, string, string, Record<string, unknown>]> = [
        [DISHES, 'Dishes', ELI, { estimated_duration_secs: 600, description: 'Pans as well' }],
        [LAUNDRY, 'Laundry', ELI, { estimated_duration_secs: 300, ...laundry }],
        [TEETH, 'Brush teeth', ELI, { estimated_duration_secs: 120, hide_from_day_list: 1 }],
        [HENS, 'Feed the hens', FAY, { estimated_duration_secs: 300 }],
    ];
    const created_at = '2027-03-01T00:00:00.000Z';
    for (const [index, [id, title, , more]] of Array.from(chores.entries())) await device.receive('chores', [{ id, title, sort_order: index, exdates: '[]', hide_from_day_list: 0, created_at, ...more }]);
    await device.receive('chore_versions', chores.map(([id, , person]) => ({
        id: `${id}.2027-03-01`, chore_id: id, effective_from: '2027-03-01', start_date: '2027-03-01', rrule: 'FREQ=DAILY', is_ended: 0, assignee_ids: JSON.stringify([person]), rotation_type: 'none', is_joint: 0, is_up_for_grabs: 0,
        reward_type: 'weight', weight: 1, changed_at: created_at,
    })));
    await device.receive('routines', [{ id: BEDTIME, name: 'Bedtime', on_step_overrun: 'wait', sort_order: 0, created_at }]);
    await device.receive('routine_steps', [{ id: `${BEDTIME}.${TEETH}`, routine_id: BEDTIME, chore_id: TEETH, position: 0 }]);
    for (const run of runs) await device.receive('countdown_runs', [run]);
    render(<Phone manager={phoneSession(device, principal)} frozen={frozen}><Countdown /></Phone>);
    await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull());
}
const eli: Principal = { type: 'kid', familyMemberId: ELI };
const dana: Principal = { type: 'parent', familyMemberId: DANA };
const nobody: Principal = { type: 'kid', familyMemberId: null } as Principal;

const button = (name: string) => screen.getByRole('button', { name });
const press = (element: HTMLElement) => act(async () => void fireEvent.click(element));
const timer = () => screen.getByRole('timer').getAttribute('aria-label');
const runs = () => device.rows('SELECT family_member_id, day, routine_id, status, current_chore_id, step_extension_count, stopped_reason, last_interaction_at FROM countdown_runs ORDER BY day') as Promise<Array<Record<string, unknown>>>;
const completions = () => device.rows('SELECT chore_id, completed_by, marked_by FROM chore_completions WHERE completed_at IS NOT NULL');
/** Moves the clock on; the screen reads it within a second. */
function moveTo(time: string) {
    vi.setSystemTime(at(time));
    device.setNow(at(time).toISOString());
}
const soon = { timeout: 3000 };

const running = (more = {}) => ({
    id: `${ELI}.${TODAY}`, family_member_id: ELI, day: TODAY, status: 'running', current_chore_id: DISHES, skipped_chore_ids: '[]', step_extension_secs: 0, step_extension_count: 0,
    started_at: at('11:55:00').toISOString(), step_started_at: at('11:55:00').toISOString(), last_interaction_at: at('11:55:00').toISOString(), ...more,
});

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: at('12:00:00') });
    vi.clearAllMocks();
});
afterEach(async () => {
    cleanup();
    vi.useRealTimers();
    await device.close();
});

describe('the countdown on the phone', () => {
    it('shows whoever is logged in their own, and runs it a step at a time', async () => {
        await open(eli);
        expect(screen.getByText('Up next')).toBeInTheDocument();
        expect(screen.getByText('Dishes')).toBeInTheDocument();
        expect(screen.getByText('Takes 10m')).toBeInTheDocument();
        await press(button('Start'));
        await waitFor(() => expect(timer()).toBe('10:00'));
        expect(screen.queryByText('Nice work!')).toBeNull();
        expect(screen.getByText('Pans as well')).toBeInTheDocument();
        expect(screen.getByText('Laundry')).toBeInTheDocument();
        moveTo('12:04:00');
        await waitFor(() => expect(timer()).toBe('6:00'), soon);

        await press(button('Done'));
        await waitFor(() => expect(screen.getByText('Nice work!')).toBeInTheDocument());
        expect(await completions()).toEqual([{ chore_id: DISHES, completed_by: ELI, marked_by: null }]);
        expect(await runs()).toMatchObject([{ status: 'running', current_chore_id: LAUNDRY }]);
        moveTo('12:05:00');
        await waitFor(() => expect(timer()).toMatch(/^4:/), soon);
        await press(button('Stop'));
        await waitFor(() => expect(button('Start')).toBeInTheDocument());
        expect(await runs()).toMatchObject([{ status: 'stopped', stopped_reason: 'user' }]);
    });

    it('lets a kid watch another’s and a parent run it', async () => {
        await open(eli);
        await press(button("Show Fay's countdown"));
        expect(screen.getByText('Feed the hens')).toBeInTheDocument();
        expect(screen.getByText('Only Fay or a parent can start this countdown.')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();

        cleanup();
        await device.close();
        await open(dana);
        await press(button("Show Fay's countdown"));
        await press(button('Start'));
        await press(await screen.findByRole('button', { name: 'Done' }));
        await waitFor(async () => expect(await completions()).toEqual([{ chore_id: HENS, completed_by: FAY, marked_by: DANA }]));
    });

    it('asks who is starting one when nobody is logged in, and lets only them or a parent', async () => {
        await open(nobody);
        await press(button("Show Eli's countdown"));
        await press(button('Start'));
        const sheet = within(screen.getByRole('dialog'));
        expect(sheet.getByText('Who’s starting this?')).toBeInTheDocument();
        expect(sheet.getByText('This is Eli’s countdown.')).toBeInTheDocument();
        await press(sheet.getByRole('button', { name: /Fay/ }));
        await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('This is Eli’s countdown', 'Fay is checking off chores now. Only Eli or a parent can run it.'));
        expect(await runs()).toEqual([]);
        expect(screen.getByText('Only Eli or a parent can start this countdown.')).toBeInTheDocument();

        cleanup();
        await device.close();
        await open(nobody);
        await press(button("Show Eli's countdown"));
        await press(button('Start'));
        await press(within(screen.getByRole('dialog')).getByRole('button', { name: /Eli/ }));
        await waitFor(async () => expect(await runs()).toMatchObject([{ family_member_id: ELI, status: 'running' }]));
    });

    it('runs a routine by itself', async () => {
        await open(eli);
        await press(button('Start Bedtime'));
        await waitFor(() => expect(timer()).toBe('2:00'));
        expect(screen.getByText('Bedtime')).toBeInTheDocument();
        expect(await runs()).toMatchObject([{ routine_id: BEDTIME, current_chore_id: TEETH }]);
    });

    it('asks whether anyone is there once a step is well over, and gives it more time', async () => {
        await open(eli, { runs: [running()] });
        await waitFor(() => expect(timer()).toBe('5:00'));
        // Its time was up at 12:05, and it waits five minutes before asking and ten for an answer.
        moveTo('12:12:00');
        const prompt = within(await screen.findByTestId('countdown-prompt', {}, soon));
        expect(prompt.getByText('Still working on Dishes?')).toBeInTheDocument();
        await press(prompt.getByRole('button'));
        await waitFor(() => expect(screen.queryByTestId('countdown-prompt')).toBeNull());
        expect(await runs()).toMatchObject([{ status: 'running', step_extension_count: 1 }]);
    });

    it('stops a run nobody answered for, and one left from yesterday', async () => {
        await open(eli, { runs: [running({ step_started_at: at('08:00:00').toISOString(), last_interaction_at: at('08:00:00').toISOString() }), running({ id: `${ELI}.${YESTERDAY}`, day: YESTERDAY })] });
        await waitFor(async () => expect(await runs()).toMatchObject([{ day: YESTERDAY, status: 'stopped', stopped_reason: 'day_boundary' }, { day: TODAY, status: 'stopped', stopped_reason: 'timeout' }]));
    });

    it('counts a touch anywhere as someone being there', async () => {
        await open(eli, { runs: [running()] });
        await waitFor(() => expect(timer()).toBe('5:00'));
        await press(screen.getByText('Pans as well'));
        await waitFor(async () => expect(new Date((await runs())[0]!.last_interaction_at as string).getTime()).toBe(at('12:00:00').getTime()));
    });

    it('changes nothing while the family’s server is taking no changes', async () => {
        await open(eli, { frozen: true, runs: [running({ id: `${ELI}.${YESTERDAY}`, day: YESTERDAY })] });
        expect(screen.getByText('Changes are paused on the family server.')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
        expect(await runs()).toMatchObject([{ status: 'running' }]);
    });
});
