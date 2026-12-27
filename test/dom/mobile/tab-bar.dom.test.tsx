// @vitest-environment jsdom

import React from 'react';
import { act, cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Principal } from '@family-organizer/data';
import type { TestDevice } from '@/test/utils/device';
import { Phone, phoneSession } from '@/test/utils/phone-session';
import { openScreenDevice } from '@/test/utils/screen-device';
import TabsLayout from '../../../mobile/app/sync/(tabs)/_layout';
import MessagesPage from '../../../mobile/app/sync/(tabs)/messages';

// The phone's tab bar on PowerSync: its tabs, their badges, and the last one, which is whoever is logged in.

const router = vi.hoisted(() => ({ push: vi.fn(), navigate: vi.fn() }));
const turned = vi.hoisted(() => ({ page: 'dashboard', setOptions: vi.fn() }));
vi.mock('expo-router', async () => {
    const { Children } = await import('react');
    // A button for each tab, by its title, with its badge.
    const Tabs = ({ children, screenOptions, initialRouteName }: any) => (
        <nav data-first={initialRouteName}>
            {Children.map(children, ({ props: { name, options, listeners } }: any) => {
                const { tabBarBadge, tabBarIcon } = screenOptions({ route: { name } });
                return (
                    <button data-testid={options.tabBarButtonTestID} onClick={() => listeners?.tabPress({ preventDefault: () => undefined })}>
                        {tabBarIcon({ color: '#fff', focused: false, size: 20 })}
                        <span data-title>{options.title}</span>
                        {tabBarBadge ? <sup>{tabBarBadge}</sup> : null}
                    </button>
                );
            })}
        </nav>
    );
    Tabs.Screen = () => null;
    return { router, Tabs, useSegments: () => ['sync', '(tabs)', turned.page], useNavigation: () => turned };
});
const network = vi.hoisted(() => ({ isOnline: true, isOffline: false }));
vi.mock('react-native', () => import('@/test/utils/react-native'));
vi.mock('react-native-safe-area-context', async () => ({ SafeAreaView: (await import('@/test/utils/react-native')).View }));
vi.mock('@expo/vector-icons/Ionicons', () => ({ default: () => null }));
vi.mock('../../../mobile/src/components/AvatarPhotoImage', () => ({ AvatarPhotoImage: ({ fallback }: any) => fallback }));
vi.mock('../../../mobile/src/providers/NetworkStatusProvider', () => ({ useNetworkStatus: () => network }));
vi.mock('../../../mobile/src/providers/DeviceSessionProvider', () => ({ useDeviceSession: () => ({ clearDeviceSession: vi.fn() }) }));
vi.mock('../../../mobile/src/lib/server-url', () => ({ getServerUrl: () => 'https://family.test' }));
vi.mock('../../../mobile/src/theme/ThemeProvider', async () => {
    const { getThemeColors } = await import('../../../mobile/src/theme/tokens');
    return { useAppTheme: () => ({ colors: getThemeColors('classic'), themeName: 'classic' }) };
});

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [DANA, ELI, THREAD] = [uuid(1), uuid(2), uuid(41)];

let device: TestDevice;
async function open(principal: Principal) {
    device = await openScreenDevice(principal);
    await device.receive('family_members', [{ id: DANA, name: 'Dana', role: 'parent', sort_order: 0 }, { id: ELI, name: 'Eli', role: 'child', sort_order: 1 }]);
    await device.receive('message_threads', [{ id: THREAD, latest_message_at: '2027-03-10T09:00:00.000Z', created_at: '2027-03-01T00:00:00.000Z' }]);
    await device.receive('message_thread_members', [{ id: `${THREAD}.${ELI}`, thread_id: THREAD, family_member_id: ELI, last_read_at: '2027-03-09T09:00:00.000Z', is_archived: 0 }]);
    const manager = phoneSession(device, principal);
    render(<Phone manager={manager}><TabsLayout /></Phone>);
    await screen.findByTestId('tab-chores');
    return manager;
}
const press = (element: HTMLElement) => act(async () => void fireEvent.click(element));
afterEach(async () => {
    cleanup();
    Object.assign(network, { isOnline: true, isOffline: false });
    await device?.close();
});

describe('the phone’s tab bar', () => {
    it('lets the phone be turned on the Calendar, and on no other tab', async () => {
        const manager = await open({ type: 'kid', familyMemberId: ELI });
        await waitFor(() => expect(turned.setOptions).toHaveBeenLastCalledWith({ orientation: 'portrait_up' }));
        cleanup();
        turned.page = 'calendar';
        render(<Phone manager={manager}><TabsLayout /></Phone>);
        await screen.findByTestId('tab-chores');
        await waitFor(() => expect(turned.setOptions).toHaveBeenLastCalledWith({ orientation: 'all' }));
        turned.page = 'dashboard';
    });

    it('has the old tabs in their order, opens on Today, and counts what is unread', async () => {
        await open({ type: 'kid', familyMemberId: ELI });
        expect(screen.getByRole('navigation')).toHaveAttribute('data-first', 'dashboard');
        expect(screen.getAllByRole('button').map((tab) => tab.querySelector('[data-title]')!.textContent)).toEqual(['Today', 'Chores', 'Tasks', 'Calendar', 'Messages', 'Finance', 'More', 'Eli']);
        expect(await within(screen.getByTestId('tab-messages')).findByText('1')).toBeInTheDocument();
        expect(screen.getByTestId('tab-more').querySelector('sup')).toBeNull();
    });

    it('switches to someone else, or logs out, from the last tab', async () => {
        const manager = await open({ type: 'parent', familyMemberId: DANA });
        expect(within(screen.getByTestId('tab-more')).getByText('P')).toBeInTheDocument();
        await press(screen.getByTestId('tab-profile-menu'));
        expect(within(screen.getByRole('dialog')).getByText('Parent')).toBeInTheDocument();
        await press(screen.getByTestId('profile-menu-switch-user-button'));
        expect(within(screen.getByRole('dialog')).getByText('Switch profiles')).toBeInTheDocument();
        await press(screen.getByText('Done'));
        await press(screen.getByTestId('tab-profile-menu'));
        await press(screen.getByTestId('profile-menu-logout-button'));
        expect(manager.signOut).toHaveBeenCalledOnce();
    });

    it('is where to log in when nobody is, and says when the phone is offline', async () => {
        Object.assign(network, { isOnline: false, isOffline: true });
        const manager = await open({ type: 'kid', familyMemberId: null } as Principal);
        expect(within(screen.getByTestId('tab-more')).getByText('!')).toBeInTheDocument();
        await press(screen.getByText('Log in'));
        await press(await screen.findByTestId(`sync-member-${ELI}`));
        await press(screen.getByTestId('sync-unlock'));
        expect(manager.signIn).toHaveBeenCalledWith({ familyMemberId: ELI, pin: '', remember: false });
    });

    it('says so on a page that has not moved', async () => {
        device = null as never;
        render(<MessagesPage />);
        expect(screen.getByText('Messages isn’t here yet')).toBeInTheDocument();
    });
});
