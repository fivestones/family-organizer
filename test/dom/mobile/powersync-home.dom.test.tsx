// @vitest-environment jsdom

import React from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Principal } from '@family-organizer/data';
import { SESSION_TOKEN_HEADER } from '@family-organizer/data/session/platform';
import { setWritesPaused } from '@family-organizer/data/session/freeze';
import type { TestDevice } from '@/test/utils/device';
import { openScreenDevice } from '@/test/utils/screen-device';
import { phoneSession } from '@/test/utils/phone-session';
import { deviceJournal } from '../../../mobile/src/lib/device-journal';
import { PowerSyncHome } from '../../../mobile/src/powersync/PowerSyncHome';
import { useSession } from '../../../mobile/src/powersync/session';

// The frame of the phone's app on PowerSync: what it tells the server of itself, and what reaches the screens in it.

const stood = vi.hoisted(() => ({ manager: null as any, kept: new Map<string, string>(), device: { readDeviceToken: async () => 'v2.token', validateDeviceSession: async () => undefined, clearDeviceSession: async () => undefined } }));
vi.mock('react-native', () => import('@/test/utils/react-native'));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaProvider: ({ children }: any) => children, useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }) }));
vi.mock('react-native-mmkv', () => ({
    createMMKV: () => ({ getAllKeys: () => Array.from(stood.kept.keys()), getString: (key: string) => stood.kept.get(key), set: (key: string, value: string) => void stood.kept.set(key, value), remove: (key: string) => stood.kept.delete(key) }),
}));
vi.mock('../../../mobile/src/powersync/calendar/ModalSheet', () => ({ ModalSheet: ({ children }: any) => children }));
vi.mock('../../../mobile/src/powersync/messages/MessageNotices', () => ({ MessageNotices: () => null }));
vi.mock('../../../mobile/src/powersync/messages/outbox', () => ({ OutboxProvider: ({ children }: any) => children }));
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }));
vi.mock('@expo/vector-icons/Ionicons', () => ({ default: () => null }));
vi.mock('expo-router', () => ({ router: {}, useNavigationContainerRef: () => ({ getRootState: () => undefined }) }));
vi.mock('../../../mobile/src/components/AvatarPhotoImage', () => ({ AvatarPhotoImage: ({ fallback }: any) => fallback }));
vi.mock('../../../mobile/src/powersync/platform', () => ({ nativePlatform: async () => ({}) }));
vi.mock('@family-organizer/data/session/manager', () => ({ SessionManager: { start: async () => stood.manager } }));
vi.mock('../../../mobile/src/lib/server-url', () => ({ getServerUrl: () => 'https://family.test' }));
vi.mock('../../../mobile/src/providers/NetworkStatusProvider', () => ({ useNetworkStatus: () => ({ isOnline: true, isOffline: false }) }));
vi.mock('../../../mobile/src/providers/DeviceSessionProvider', () => ({ useDeviceSession: () => stood.device }));
vi.mock('../../../mobile/src/theme/ThemeProvider', async () => {
    const { getThemeColors } = await import('../../../mobile/src/theme/tokens');
    return { useAppTheme: () => ({ colors: getThemeColors('classic'), themeName: 'classic' }) };
});

const ELI = '00000000-0000-4000-8000-000000000002';
const eli: Principal = { type: 'kid', familyMemberId: ELI };
const says = (more = {}) => ({ backend: 'powersync', installationId: 'x', dataGeneration: 3, writesFrozen: false, minClientBuild: 0, powersyncUrl: '/powersync', ...more });

let device: TestDevice;
let answer: object | null;
const server = vi.fn(async (_url: string, _options: { headers: Record<string, string>; body: string }) => {
    if (!answer) throw new TypeError('Network request failed');
    return { status: 200, json: async () => answer };
});
const Screen = () => <p>{(useSession() as any).frozen ? 'read only' : 'open'}</p>;
const restart = vi.fn(async () => undefined);
const open = async (config = says()) => {
    render(<PowerSyncHome config={config} onRestart={restart}><Screen /></PowerSyncHome>);
    await screen.findByText(/^(read only|open)$/);
    await waitFor(() => expect(server).toHaveBeenCalled());
    await act(async () => undefined);
};

beforeEach(async () => {
    stood.kept.clear();
    vi.stubGlobal('fetch', server);
    answer = says();
    device = await openScreenDevice(eli, { now: '2027-03-10T12:00:00' });
    await device.receive('family_members', [{ id: ELI, name: 'Eli', role: 'child', sort_order: 0 }]);
    stood.manager = Object.assign(phoneSession(device, eli), { countUnsent: async () => 2, reconnected: async () => undefined, stop: async () => undefined });
});
afterEach(async () => {
    cleanup();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    setWritesPaused(false);
    await device.close();
});

describe('the phone, on PowerSync', () => {
    it('tells the server who is on it and what it has not sent', async () => {
        await open();
        const [url, { headers, body }] = server.mock.calls[0]!;
        expect(url).toBe('https://family.test/api/devices/check-in');
        expect(headers).toMatchObject({ Authorization: 'Bearer v2.token', [SESSION_TOKEN_HEADER]: device.device.sessionToken });
        expect(JSON.parse(body)).toMatchObject({ backend: 'powersync', familyMemberId: ELI, unsentCount: 2, oldestUnsentAt: expect.any(String) });
        expect(screen.getByText('open')).toBeInTheDocument();
    });

    it('makes its screens read only while changes are paused, whatever it was started on', async () => {
        answer = says({ writesFrozen: true });
        await open();
        expect(await screen.findByText('read only')).toBeInTheDocument();
        expect(screen.getByTestId('app-notice')).toHaveTextContent('Changes are paused');
    });

    it('opens them again when the pause it was started in is over', async () => {
        await open(says({ writesFrozen: true }));
        expect(await screen.findByText('open')).toBeInTheDocument();
    });

    it('with no server, goes by what that last said', async () => {
        answer = null;
        await open(says({ writesFrozen: true }));
        expect(screen.getByText('read only')).toBeInTheDocument();
    });

    it('starts again when the data was replaced', async () => {
        answer = says({ dataGeneration: 4 });
        await open();
        await waitFor(() => expect(restart).toHaveBeenCalledTimes(1));
    });

    it('shows what had not been sent to InstantDB when the family moved, with who made it', async () => {
        deviceJournal.write({ id: 'a', at: '2027-03-09T15:12:00.000Z', by: ELI, what: 'Completed “Dishes”', state: 'kept' });
        await open();
        await act(async () => screen.getByRole('button', { name: 'Show' }).click());
        expect(screen.getByRole('dialog')).toHaveTextContent(/Completed “Dishes”Eli · /);
    });
});
