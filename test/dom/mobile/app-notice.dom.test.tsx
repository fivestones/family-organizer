// @vitest-environment jsdom

import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { areWritesPaused, setWritesPaused } from '@family-organizer/data/session/freeze';
import { Keyboard } from '@/test/utils/react-native';
import { InstallationWatch } from '@family-organizer/data/session/watch';
import { AppNotice } from '../../../mobile/src/components/AppNotice';
import { sendReport } from '../../../mobile/src/lib/check-in';
import { DeviceSessionProvider, useDeviceSession } from '../../../mobile/src/providers/DeviceSessionProvider';

// What the phone does about what the server says of itself. The server is a stand-in for fetch, and React
// Native is stood in for too, so this is what is said and done and not how it looks.

const stood = vi.hoisted(() => ({
    token: { current: 'v2.first' as string | null },
    refresh: vi.fn(),
}));
vi.mock('react-native', () => import('@/test/utils/react-native'));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaProvider: ({ children }: any) => children, useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }) }));
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }));
vi.mock('@expo/vector-icons/Ionicons', () => ({ default: () => null }));
vi.mock('../../../mobile/src/lib/diagnostics', () => ({ recordDiagnostic: () => undefined }));
vi.mock('../../../mobile/src/lib/server-url', () => ({ getServerUrl: () => 'https://family.test' }));
vi.mock('../../../mobile/src/lib/device-session-store', () => ({
    getDeviceSessionToken: async () => stood.token.current,
    setDeviceSessionToken: async (token: string | null) => void (stood.token.current = token),
}));
vi.mock('../../../mobile/src/lib/api-client', () => ({ refreshMobileDeviceSession: stood.refresh }));
vi.mock('../../../mobile/src/providers/NetworkStatusProvider', () => ({ useNetworkStatus: () => ({ isOnline: true, isOffline: false }) }));
vi.mock('../../../mobile/src/theme/ThemeProvider', async () => {
    const { getThemeColors } = await import('../../../mobile/src/theme/tokens');
    return { useAppTheme: () => ({ colors: getThemeColors('classic'), themeName: 'classic' }) };
});

const says = (more = {}) => ({ installationId: 'x', dataGeneration: 1, writesFrozen: false, minClientBuild: 0, powersyncUrl: '/powersync', ...more });
let answer: { status: number; body: unknown };
const server = vi.fn(async (_url: string, _options: { headers: Record<string, string>; body: string }) => ({ status: answer.status, json: async () => answer.body }));
const restart = vi.fn(async () => undefined);

function Activation() {
    const { activationIssue, activationRequired } = useDeviceSession() as any;
    return activationRequired ? <p>Activate: {activationIssue?.message}</p> : null;
}
function App() {
    const { isBootstrapping, readDeviceToken } = useDeviceSession() as any;
    const watch = React.useMemo(() => new InstallationWatch({
        running: { build: 3, dataGeneration: 1 },
        report: async () => ({ familyMemberId: 'eli', unsentCount: 1, oldestUnsentAt: '2026-12-25T15:12:00.000Z' }),
        send: (report) => sendReport(report, readDeviceToken),
    }), [readDeviceToken]);
    return isBootstrapping ? null : <AppNotice watch={watch} onRestart={restart}><p>The day</p></AppNotice>;
}
const open = async () => {
    render(<DeviceSessionProvider><App /><Activation /></DeviceSessionProvider>);
    await waitFor(() => expect(server).toHaveBeenCalled());
    await act(async () => undefined);
};
const aMinute = () => act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));

let turn = 1;
beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-26T12:00:00Z').getTime() + turn++ * 3_600_000, shouldAdvanceTime: true });
    stood.token.current = 'v2.first';
    stood.refresh.mockReset().mockResolvedValue({ deviceSessionToken: 'v2.second' });
    vi.stubGlobal('fetch', server);
    answer = { status: 200, body: says() };
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    Keyboard.isVisible.mockReturnValue(false);
    setWritesPaused(false);
});

describe('the phone', () => {
    it('tells the server what it has not sent, with the token it has just been given, and says nothing while all is well', async () => {
        await open();
        const [url, { headers, body }] = server.mock.calls.at(-1)!;
        expect([url, headers.Authorization]).toEqual(['https://family.test/api/devices/check-in', 'Bearer v2.second']);
        expect(JSON.parse(body)).toEqual({ build: 3, familyMemberId: 'eli', unsentCount: 1, oldestUnsentAt: '2026-12-25T15:12:00.000Z' });
        expect(screen.queryByTestId('app-notice')).toBeNull();
        expect(screen.getByText('The day')).toBeInTheDocument();
    });

    it('pauses changes and lets them go on by itself', async () => {
        await open();
        answer = { status: 200, body: says({ writesFrozen: true }) };
        await aMinute();
        expect(screen.getByTestId('app-notice')).toHaveTextContent('Changes are paused while Family Organizer is being moved.');
        expect(areWritesPaused()).toBe(true);
        answer = { status: 200, body: says() };
        await aMinute();
        expect(screen.queryByTestId('app-notice')).toBeNull();
        expect(areWritesPaused()).toBe(false);
    });

    it('starts again when the family’s data has been replaced, though not under someone typing, and not over and over', async () => {
        Keyboard.isVisible.mockReturnValue(true);
        answer = { status: 200, body: says({ dataGeneration: 2 }) };
        await open();
        expect(screen.getByTestId('app-notice')).toHaveTextContent('Family Organizer has moved.');
        expect([restart.mock.calls.length, areWritesPaused()]).toEqual([0, true]);
        Keyboard.isVisible.mockReturnValue(false);
        await aMinute();
        expect(restart).toHaveBeenCalledTimes(1);
        await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Reload' })));
        expect(restart).toHaveBeenCalledTimes(2);
    });

    it('says that it has to be updated, which it cannot do by itself', async () => {
        answer = { status: 200, body: says({ minClientBuild: 1000 }) };
        await open();
        expect(screen.getByTestId('app-notice')).toHaveTextContent('There is a new version of Family Organizer. Ask a parent to put it on this device.');
        expect(screen.queryByRole('button', { name: 'Reload' })).toBeNull();
        expect(restart).not.toHaveBeenCalled();
    });

    it('goes back to the activation page when it was removed', async () => {
        await open();
        answer = { status: 401, body: { code: 'device_removed' } };
        stood.refresh.mockRejectedValue(Object.assign(new Error('Unauthorized device'), { status: 401, data: { reason: 'removed' } }));
        await aMinute();
        expect(screen.getByText(/^Activate: A parent took this device off the family’s list of devices\./)).toBeInTheDocument();
        expect(stood.token.current).toBeNull();
    });

    it('stays where it is when only its old token was turned down', async () => {
        await open();
        answer = { status: 401, body: { code: 'unauthorized_device' } };
        stood.refresh.mockResolvedValue({ deviceSessionToken: 'v2.third' });
        await aMinute();
        expect(stood.token.current).toBe('v2.third');
        expect(screen.queryByText(/^Activate:/)).toBeNull();
    });
});
