// @vitest-environment jsdom

import React from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Principal } from '@family-organizer/data';
import type { TestDevice } from '@/test/utils/device';
import { openScreenDevice } from '@/test/utils/screen-device';
import { Phone, phoneSession } from '@/test/utils/phone-session';
import { putInFront } from '../../../mobile/src/powersync/messages/front';
import { askToNotify, MessageNotices } from '../../../mobile/src/powersync/messages/MessageNotices';

// What the phone tells someone of new messages, over a real local database. The phone's own notices are stood in for by
// two lists: those it has shown, and those it is keeping for later.

const { phone, router } = vi.hoisted(() => ({
    phone: { shown: [] as any[], waiting: [] as any[], tap: null as null | ((response: unknown) => void), allows: { granted: true, canAskAgain: false }, ask: vi.fn() },
    router: { navigate: vi.fn() },
}));
vi.mock('react-native', () => import('@/test/utils/react-native'));
vi.mock('expo-router', () => ({ router }));
vi.mock('expo-notifications', () => ({
    SchedulableTriggerInputTypes: { DATE: 'date' },
    setNotificationHandler: vi.fn(),
    getPermissionsAsync: async () => phone.allows,
    requestPermissionsAsync: phone.ask,
    getAllScheduledNotificationsAsync: async () => [...phone.waiting],
    cancelScheduledNotificationAsync: async (identifier: string) => void (phone.waiting = phone.waiting.filter((notice) => notice.identifier !== identifier)),
    scheduleNotificationAsync: async (notice: any) => void (notice.trigger ? phone.waiting : phone.shown).push(notice),
    addNotificationResponseReceivedListener: (hear: (response: unknown) => void) => {
        phone.tap = hear;
        return { remove: () => void (phone.tap = null) };
    },
}));
vi.mock('@expo/vector-icons/Ionicons', () => ({ default: () => null }));
vi.mock('../../../mobile/src/components/AvatarPhotoImage', () => ({ AvatarPhotoImage: ({ fallback }: any) => fallback }));
vi.mock('../../../mobile/src/powersync/calendar/ModalSheet', () => ({ ModalSheet: ({ children }: any) => children }));
vi.mock('../../../mobile/src/providers/NetworkStatusProvider', () => ({ useNetworkStatus: () => ({ isOnline: true, isOffline: false }) }));
vi.mock('../../../mobile/src/providers/DeviceSessionProvider', () => ({ useDeviceSession: () => ({}) }));
vi.mock('../../../mobile/src/lib/server-url', () => ({ getServerUrl: () => 'https://family.test' }));
vi.mock('../../../mobile/src/theme/ThemeProvider', async () => {
    const { getThemeColors } = await import('../../../mobile/src/theme/tokens');
    return { useAppTheme: () => ({ colors: getThemeColors('classic'), themeName: 'classic' }) };
});

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [DANA, ELI] = [uuid(1), uuid(2)];
const [FAMILY, DIRECT, QUIET, OTHERS] = [11, 12, 13, 14].map(uuid);
const eli: Principal = { type: 'kid', familyMemberId: ELI };
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

let device: TestDevice;
const titles: Record<string, string | null> = { [FAMILY]: 'Family', [DIRECT]: null, [QUIET]: 'Quiet', [OTHERS]: 'Others' };
/** The newest message of a thread is now this one. */
const say = (id: string, preview: string, at: string, author = DANA) =>
    act(() => device.receive('message_threads', [{ id, thread_type: id === DIRECT ? 'direct' : 'group', title: titles[id], latest_message_at: at, latest_message_author_id: author, latest_message_preview: preview, created_at: minutesAgo(900) }]));
const place = (thread: string, person: string, more = {}) => ({ id: `${thread}.${person}`, thread_id: thread, family_member_id: person, member_role: 'member', notification_level: thread === QUIET ? 'mute' : 'all', is_archived: 0, joined_at: minutesAgo(900), ...more });
const settled = () => act(() => new Promise((resolve) => setTimeout(resolve, 120)));

async function open(preferences = {}) {
    device = await openScreenDevice(eli, { now: new Date().toISOString() });
    await device.receive('family_members', [
        { id: DANA, name: 'Dana', role: 'parent', sort_order: 0 },
        { id: ELI, name: 'Eli', role: 'child', sort_order: 1, ...preferences },
    ]);
    await device.receive('message_thread_members', [...[FAMILY, DIRECT, QUIET].flatMap((thread) => [DANA, ELI].map((person) => place(thread, person))), place(OTHERS, DANA)]);
    for (const thread of [FAMILY, DIRECT, QUIET, OTHERS]) await say(thread, 'Said before', minutesAgo(60));
    const view = render(<Phone manager={phoneSession(device, eli)}><MessageNotices /></Phone>);
    await settled();
    return view;
}
const digest = { message_digest_mode: 'digest', message_digest_window_minutes: 60 };

beforeEach(() => {
    Object.assign(phone, { shown: [], waiting: [], allows: { granted: true, canAskAgain: false } });
    vi.clearAllMocks();
});
afterEach(async () => {
    cleanup();
    await device?.close();
});

describe('a new message', () => {
    it('is told at once, under what its thread is called, and what was there already is not', async () => {
        await open();
        expect(phone.shown).toEqual([]);
        await say(DIRECT, 'Want to play?', minutesAgo(1));
        await waitFor(() => expect(phone.shown).toHaveLength(1));
        expect(phone.shown[0].content).toMatchObject({ title: 'Dana', body: 'Want to play?', data: { memberId: ELI, threadId: DIRECT } });
    });

    it('is not told when it is their own, in a thread they quieted or are not in, or on the screen in front of them', async () => {
        await open();
        await say(FAMILY, 'Mine', minutesAgo(3), ELI);
        await say(QUIET, 'Psst', minutesAgo(3));
        await say(OTHERS, 'Not for Eli', minutesAgo(3));
        const leave = putInFront(DIRECT);
        await say(DIRECT, 'Seen as it came', minutesAgo(3));
        await settled();
        expect(phone.shown).toEqual([]);
        leave();
        await say(DIRECT, 'And another', minutesAgo(2));
        await waitFor(() => expect(phone.shown.map(({ content }) => content.body)).toEqual(['And another']));
    });

    it('opens its thread when its notice is pressed, for the one it was for', async () => {
        await open();
        const press = (data: object) => phone.tap!({ notification: { request: { content: { data } } } });
        press({ memberId: DANA, threadId: FAMILY });
        expect(router.navigate).not.toHaveBeenCalled();
        press({ memberId: ELI, threadId: DIRECT });
        expect(router.navigate).toHaveBeenCalledWith({ pathname: '/sync/messages', params: { threadId: DIRECT } });
    });
});

describe('messages told together', () => {
    it('are one notice for later, which grows, and whose time does not move', async () => {
        await open(digest);
        await say(DIRECT, 'Want to play?', minutesAgo(3));
        await waitFor(() => expect(phone.waiting).toHaveLength(1));
        const first = phone.waiting[0];
        expect(first.content).toMatchObject({ title: 'Dana', body: 'Want to play?' });
        const due = first.trigger.date.getTime();
        expect(Math.abs(due - Date.now() - 60 * 60_000)).toBeLessThan(10_000);
        await say(FAMILY, 'Dinner', minutesAgo(2));
        await waitFor(() => expect(phone.waiting[0]?.content.body).toBe('2 new messages across 2 threads: Dana, Family'));
        expect(phone.waiting).toHaveLength(1);
        expect(phone.waiting[0].trigger.date.getTime()).toBe(due);
        expect(phone.shown).toEqual([]);
    });

    it('leave out what was read or removed since', async () => {
        await open(digest);
        await say(DIRECT, 'Want to play?', minutesAgo(3));
        await say(FAMILY, 'Dinner', minutesAgo(2));
        await waitFor(() => expect(phone.waiting[0]?.content.data.held).toHaveLength(2));
        await act(() => device.receive('message_thread_members', [place(DIRECT, ELI, { last_read_at: minutesAgo(1) })]));
        await waitFor(() => expect(phone.waiting[0]?.content.body).toBe('Dana: Dinner'));
        await say(FAMILY, 'Said before', minutesAgo(60));
        await waitFor(() => expect(phone.waiting).toEqual([]));
    });

    it('wait through quiet hours', async () => {
        await open({ message_quiet_hours_enabled: 1, message_quiet_hours_start: '00:00', message_quiet_hours_end: '00:00' });
        await say(DIRECT, 'Still up?', minutesAgo(1));
        await waitFor(() => expect(phone.waiting).toHaveLength(1));
        expect(phone.shown).toEqual([]);
    });

    it('are not told to whoever uses the phone next', async () => {
        const view = await open(digest);
        await say(DIRECT, 'Want to play?', minutesAgo(3));
        await waitFor(() => expect(phone.waiting).toHaveLength(1));
        view.unmount();
        await waitFor(() => expect(phone.waiting).toEqual([]));
    });
});

it('asks for leave to notify once, and not again after a no', async () => {
    phone.allows = { granted: false, canAskAgain: true };
    await askToNotify();
    expect(phone.ask).toHaveBeenCalledOnce();
    phone.allows = { granted: false, canAskAgain: false };
    await askToNotify();
    expect(phone.ask).toHaveBeenCalledOnce();
});
