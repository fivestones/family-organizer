// @vitest-environment jsdom

import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Principal } from '@family-organizer/data';
import type { TestDevice } from '@/test/utils/device';
import { openScreenDevice } from '@/test/utils/screen-device';
import { Phone, phoneSession } from '@/test/utils/phone-session';
import { Alert } from '@/test/utils/react-native';
import { Files } from '../../../mobile/src/powersync/more/Files';
import { DevTools } from '../../../mobile/src/powersync/more/DevTools';
import { More } from '../../../mobile/src/powersync/more/More';
import { RoutineMarkers } from '../../../mobile/src/powersync/more/RoutineMarkers';
import { FamilyMembers } from '../../../mobile/src/powersync/more/family/FamilyMembers';
import { Payday } from '../../../mobile/src/powersync/more/payday/Payday';
import { Settings } from '../../../mobile/src/powersync/more/settings/Settings';

// The phone's More tab and the pages it opens, over a real local database, with the server stood in for.

const stood = vi.hoisted(() => ({
    push: vi.fn(), revoke: vi.fn(async () => undefined), clearDeviceSession: vi.fn(async () => undefined), setServerUrl: vi.fn(async () => undefined), setThemeName: vi.fn(async () => undefined),
    choosePhoto: vi.fn(async (): Promise<unknown> => ({ canceled: true })), cropped: vi.fn(), resized: vi.fn(),
}));
vi.mock('expo-router', () => ({ router: { push: stood.push, back: vi.fn(), canGoBack: () => true }, useLocalSearchParams: () => ({}) }));
vi.mock('react-native', () => import('@/test/utils/react-native'));
vi.mock('react-native-gesture-handler', () => import('@/test/utils/phone-gestures'));
vi.mock('react-native-reanimated', async () => {
    const { View } = await import('@/test/utils/react-native');
    return { default: { View }, useSharedValue: (value: unknown) => ({ value }), useAnimatedStyle: () => ({}), withTiming: (value: unknown) => value };
});
vi.mock('react-native-safe-area-context', async () => ({ SafeAreaProvider: ({ children }: any) => children, SafeAreaView: (await import('@/test/utils/react-native')).View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('@expo/vector-icons/Ionicons', () => ({ default: () => null }));
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }));
vi.mock('expo-image', () => ({ Image: () => null }));
vi.mock('expo-image-picker', () => ({ launchImageLibraryAsync: stood.choosePhoto }));
vi.mock('expo-image-manipulator', () => {
    const context = {
        crop(rect: unknown) { stood.cropped(rect); return context; },
        resize(size: unknown) { stood.resized(size); return context; },
        renderAsync: async () => ({ saveAsync: async () => ({ uri: 'file:///square.png' }) }),
    };
    return { ImageManipulator: { manipulate: () => context }, SaveFormat: { PNG: 'png' } };
});
vi.mock('../../../mobile/src/components/AvatarPhotoImage', () => ({ AvatarPhotoImage: ({ fallback }: any) => fallback }));
vi.mock('../../../mobile/src/components/AttachmentPreviewModal', () => ({ AttachmentPreviewModal: ({ attachment }: any) => (attachment ? <div data-testid="preview">{attachment.name} from {attachment.url}</div> : null) }));
vi.mock('../../../mobile/src/providers/NetworkStatusProvider', () => ({ useNetworkStatus: () => ({ isOnline: true, isOffline: false }) }));
vi.mock('../../../mobile/src/providers/DeviceSessionProvider', () => ({ useDeviceSession: () => ({ clearDeviceSession: stood.clearDeviceSession, deviceSessionToken: 'secret-token', networkValidated: true }) }));
vi.mock('../../../mobile/src/lib/api-client', () => ({ revokeMobileDeviceSession: stood.revoke }));
vi.mock('../../../mobile/src/lib/server-url', () => ({ getServerUrl: () => 'https://family.test', getServerConfig: () => ({ dataGeneration: 4 }), setServerUrl: stood.setServerUrl }));
vi.mock('../../../mobile/src/theme/ThemeProvider', async () => {
    const { getThemeColors, themeOptions } = await import('../../../mobile/src/theme/tokens');
    const colors = getThemeColors('classic');
    return { useAppTheme: () => ({ colors, themeName: 'classic', themeOptions, setThemeName: stood.setThemeName }) };
});

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [DANA, ELI, FAY] = [uuid(1), uuid(2), uuid(3)];
const TODAY = '2027-03-10';
const dana: Principal = { type: 'parent', familyMemberId: DANA };
const eli: Principal = { type: 'kid', familyMemberId: ELI };
const nobody = { type: 'kid', familyMemberId: null } as Principal;

type Asked = { path: string; method?: string; body?: any; waitMs?: number };
let device: TestDevice;
let manager: ReturnType<typeof phoneSession>;
let asked: Asked[];
/** What the server answers each path with. */
let answers: Record<string, (request: Asked) => { status: number; body: unknown }>;

async function open(principal: Principal, page: React.ReactNode, { frozen, prepare }: { frozen?: boolean; prepare?: () => Promise<unknown> } = {}) {
    device = await openScreenDevice(principal, {
        now: `${TODAY}T12:00:00`,
        server: async (path, init) => {
            const request = { path, ...init } as Asked;
            asked.push(request);
            return answers[path]?.(request) ?? { status: 503, body: { error: 'The server did not say.' } };
        },
    });
    await device.receive('settings', [{ id: 'mainCurrency', value: '"USD"' }, { id: 'householdTimeZone', value: JSON.stringify(Intl.DateTimeFormat().resolvedOptions().timeZone) }]);
    await device.receive('family_members', [
        { id: DANA, name: 'Dana', role: 'parent', sort_order: 0, has_pin: 1, show_on_login: 1, color: '#3B82F6' },
        { id: ELI, name: 'Eli', role: 'child', sort_order: 1, has_pin: 0, show_on_login: 1, color: '#22C55E' },
        { id: FAY, name: 'Fay', role: 'child', sort_order: 2, has_pin: 0, show_on_login: 0, email: 'fay@example.com', photo_urls: JSON.stringify({ '64': 'old/64.png', '320': 'old/320.png', '1200': 'old/1200.png' }) },
    ]);
    await prepare?.();
    manager = phoneSession(device, principal);
    render(<Phone manager={manager} frozen={frozen}>{page}</Phone>);
    await waitFor(() => expect(screen.queryByText(/^Loading/)).toBeNull());
}

const press = (element: HTMLElement) => act(async () => void fireEvent.click(element));
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const write = (element: HTMLElement, value: string) => act(async () => void fireEvent.change(element, { target: { value } }));
const answer = (label: string) => act(async () => Alert.alert.mock.calls.at(-1)![2].find((choice: { text: string }) => choice.text === label).onPress());

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TODAY}T12:00:00`) });
    asked = [];
    answers = {};
    vi.clearAllMocks();
});
afterEach(async () => {
    cleanup();
    await device.close();
    vi.useRealTimers();
});

describe('the menu', () => {
    it('says who is logged in, opens each page, and logs out', async () => {
        await open(dana, <More />);
        expect(screen.getByText('Dana')).toBeTruthy();
        expect(screen.getByText('Nothing')).toBeTruthy();
        expect(screen.queryByText('Parent')).toBeNull();
        await press(button('Open Files'));
        expect(stood.push).toHaveBeenCalledWith('/more/files');
        await press(screen.getByTestId('more-lock-app-button'));
        expect(manager.signOut).toHaveBeenCalled();
    });

    it('marks what needs a parent for a kid, and lets nobody log in from it', async () => {
        await open(nobody, <More />);
        expect(screen.getAllByText('Parent')).toHaveLength(6);
        expect(screen.getByTestId('more-lock-app-button').textContent).toBe('Log In');
        await press(screen.getByTestId('more-lock-app-button'));
        expect(await within(await screen.findByRole('dialog')).findByText('Eli')).toBeTruthy();
    });

    it('resets the device only once that is confirmed', async () => {
        await open(eli, <More />);
        await press(screen.getByTestId('more-reset-device-button'));
        expect(stood.clearDeviceSession).not.toHaveBeenCalled();
        await answer('Reset');
        await waitFor(() => expect(stood.clearDeviceSession).toHaveBeenCalled());
        expect(stood.revoke).toHaveBeenCalled();
    });
});

describe('routine markers', () => {
    it('are marked today and reset, and only looked at on another day', async () => {
        await open(dana, <RoutineMarkers />);
        const marker = () => screen.getAllByTestId(/^routine-marker-/)[0]!;
        const label = marker().querySelector('span')!.textContent!;
        expect(marker().textContent).toContain('Not marked');
        await press(button(`Mark ${label} happened`));
        await waitFor(() => expect(marker().textContent).toMatch(/Happened .*marked by Dana/));
        await press(button(`Reset ${label}`));
        await waitFor(() => expect(marker().textContent).toContain('Not marked'));
        await press(screen.getByTestId('routine-markers-date-chip-2027-03-09'));
        await waitFor(() => expect(screen.queryByRole('button', { name: `Mark ${label} happened` })).toBeNull());
    });

    it('ask for a parent', async () => {
        await open(eli, <RoutineMarkers />);
        expect(screen.queryAllByTestId(/^routine-marker-/)).toEqual([]);
        expect(screen.getByText(/Log in as a parent to note/)).toBeTruthy();
    });
});

describe('files', () => {
    const KEY = `task/${uuid(9)}-Chapter one.pdf`;
    it('lists what was uploaded, the newest first, without profile photos until they are asked for', async () => {
        answers['/api/mobile/files'] = () => ({ status: 200, body: { files: [
            { key: `${uuid(8)}-rope.png`, size: 2048, lastModified: '2027-03-01T00:00:00Z' },
            { key: KEY, size: 1572864, lastModified: '2027-03-09T00:00:00Z' },
            { key: 'profile-photo/member-1/v/320.png', size: 10, lastModified: '2027-03-10T00:00:00Z' },
        ] } });
        await open(dana, <Files />);
        await screen.findByText('Chapter one.pdf');
        const names = () => screen.getAllByTestId(/^file-/).map((row) => row.querySelector('span')!.textContent);
        expect(names()).toEqual(['Chapter one.pdf', 'rope.png']);
        expect(screen.getByTestId(`file-${KEY}`).textContent).toContain('1.5 MB');
        await press(button('With profile photos (1)'));
        expect(names()[0]).toBe('Profile photo, 320 px');
        await write(screen.getByTestId('files-search'), 'ROPE');
        expect(names()).toEqual(['rope.png']);
        await press(button('Open rope.png'));
        expect(screen.getByTestId('preview').textContent).toBe(`rope.png from ${uuid(8)}-rope.png`);
    });

    it('says why they could not be listed, and tries again', async () => {
        await open(dana, <Files />);
        await screen.findByText('Could not load the files');
        answers['/api/mobile/files'] = () => ({ status: 200, body: { files: [] } });
        await press(button('Refresh'));
        await screen.findByText('No uploaded files yet');
    });
});

it('dev tools say what the device knows, and never its token', async () => {
    await open(dana, <DevTools />);
    expect(screen.getByTestId('dev-session').textContent).toContain('Device tokenPresent');
    expect(screen.getByTestId('dev-sync').textContent).toContain('Data generation4');
    expect(document.body.textContent).not.toContain('secret-token');
});

describe('settings', () => {
    it('changes the theme and the server for anyone, and leaves the household’s to a parent', async () => {
        await open(eli, <Settings />);
        await press(button('Use the Midnight Relay theme'));
        expect(stood.setThemeName).toHaveBeenCalledWith('dark');
        await press(button('Change Server'));
        await write(screen.getByTestId('settings-server-url-input'), 'https://other.test');
        await press(button('Save and Reconnect'));
        await waitFor(() => expect(stood.clearDeviceSession).toHaveBeenCalled());
        expect(stood.setServerUrl).toHaveBeenCalledWith('https://other.test');
        expect(screen.queryByTestId('settings-units')).toBeNull();
        expect(asked).toEqual([]);
    });

    it('keeps one currency on', async () => {
        await open(dana, <Settings />, { prepare: () => device.receive('settings', [{ id: 'enabledCurrencies', value: '["USD"]' }]) });
        const dollars = await screen.findByRole('checkbox', { name: 'United States Dollar (USD)' });
        await press(dollars);
        expect(await screen.findByText('At least one has to stay on.')).toBeTruthy();
        await press(screen.getByRole('checkbox', { name: 'Nepali Rupee (NPR)' }));
        await waitFor(async () => expect((await device.rows(`SELECT value FROM settings WHERE id = 'enabledCurrencies'`))[0]).toEqual({ value: '["USD","NPR"]' }));
    });

    it('adds a unit, once it has all it needs', async () => {
        await open(dana, <Settings />);
        await press(button('Add Unit'));
        const why = () => screen.getByTestId('unit-why-not').textContent;
        expect(why()).toBe('Give it a short code, such as XP');
        await write(screen.getByTestId('unit-code'), 'xp');
        await write(screen.getByTestId('unit-name'), 'Experience');
        await write(screen.getByTestId('unit-symbol'), '★');
        await press(screen.getByRole('checkbox', { name: 'It is money' }));
        await press(screen.getByTestId('unit-submit-action'));
        const unit = within(await screen.findByTestId('settings-unit-XP'));
        expect(unit.getByText('Written 12★')).toBeTruthy();
        expect(unit.getByText('Points')).toBeTruthy();
    });

    it('adds a grade type, makes it the default and deletes it', async () => {
        await open(dana, <Settings />);
        await press(button('Add Type'));
        await press(screen.getByTestId('grade-kind-stars'));
        await write(screen.getByTestId('grade-name'), 'Gold stars');
        await write(screen.getByTestId('grade-highest-value'), '0');
        expect(screen.getByTestId('grade-why-not').textContent).toBe('The highest has to be more than the lowest');
        await write(screen.getByTestId('grade-highest-value'), '3');
        await press(screen.getByTestId('grade-submit-action'));
        const types = within(screen.getByTestId('settings-grade-types'));
        await types.findByText('Gold stars');
        const [saved] = await device.rows('SELECT name, kind, high_value, low_value FROM grade_types');
        expect(saved).toEqual({ name: 'Gold stars', kind: 'stars', high_value: 3, low_value: 0 });
        await press(button('Delete Gold stars'));
        await answer('Delete');
        await waitFor(() => expect(types.queryByText('Gold stars')).toBeNull());
    });

    it('connects Apple Calendar, chooses what to bring in, and syncs', async () => {
        let status: any = { configured: false, account: null, calendars: [], lastRun: null, polling: null };
        answers['/api/calendar-sync/apple/status'] = () => ({ status: 200, body: status });
        answers['/api/calendar-sync/apple/connect'] = () => {
            status = { ...status, configured: true, account: { id: 'account-1', username: 'dana@example.com' }, calendars: [{ remoteCalendarId: 'home', displayName: 'Home', isEnabled: true }, { remoteCalendarId: 'work', displayName: 'Work', isEnabled: false }] };
            return { status: 200, body: { ok: true } };
        };
        answers['/api/calendar-sync/apple/settings'] = ({ body }) => {
            status = { ...status, calendars: status.calendars.map((calendar: any) => ({ ...calendar, isEnabled: body.selectedCalendarIds.includes(calendar.remoteCalendarId) })) };
            return { status: 200, body: { ok: true } };
        };
        answers['/api/calendar-sync/apple/run'] = () => ({ status: 200, body: { eventsCreated: 3, eventsUpdated: 1 } });
        await open(dana, <Settings />);
        const apple = within(screen.getByTestId('settings-apple'));
        await press(await apple.findByRole('button', { name: 'Connect' }));
        await write(screen.getByTestId('apple-username'), 'dana@example.com');
        await write(screen.getByTestId('apple-password'), 'abcd-efgh');
        await press(screen.getByTestId('apple-submit-action'));
        await apple.findByText(/Connected as dana@example.com/);
        expect(asked.find(({ path }) => path.endsWith('/connect'))).toMatchObject({ body: { username: 'dana@example.com', appSpecificPassword: 'abcd-efgh', accountLabel: 'Apple Calendar' }, waitMs: 120_000 });
        await press(apple.getByRole('checkbox', { name: 'Work' }));
        await waitFor(() => expect(apple.getByRole('checkbox', { name: 'Work' }).getAttribute('aria-checked')).toBe('true'));
        expect(asked.find(({ path }) => path.endsWith('/settings'))!.body).toEqual({ accountId: 'account-1', selectedCalendarIds: ['home', 'work'], enabled: true });
        await press(apple.getByRole('button', { name: 'Sync Now' }));
        await apple.findByText('3 added, 1 changed, 0 removed.');
    });
});

describe('family members', () => {
    const card = (id: string) => within(screen.getByTestId(`family-member-${id}`));
    const order = () => screen.getAllByTestId(/^family-member-/).map((row) => row.getAttribute('data-testid')!.slice('family-member-'.length));

    it('are listed in the family’s order, which a parent changes', async () => {
        await open(dana, <FamilyMembers />);
        expect(order()).toEqual([DANA, ELI, FAY]);
        expect(card(FAY).getByText('Not on the login screen')).toBeTruthy();
        expect(card(DANA).getByText('Set')).toBeTruthy();
        await press(button('Move Fay up'));
        await waitFor(() => expect(order()).toEqual([DANA, FAY, ELI]));
        expect(button('Move Dana up').getAttribute('aria-disabled')).toBe('true');
    });

    it('adds someone, and sets their PIN once they have reached the server', async () => {
        answers['/api/auth/pin'] = () => ({ status: 200, body: { ok: true } });
        await open(dana, <FamilyMembers />);
        await press(button('Add Member'));
        expect(screen.getByTestId('member-why-not').textContent).toBe('Give them a name');
        await write(screen.getByTestId('member-name'), 'Gus');
        await write(screen.getByTestId('member-pin'), '12');
        expect(screen.getByTestId('member-why-not').textContent).toBe('A PIN has 4 to 6 digits');
        await write(screen.getByTestId('member-pin'), '1212');
        await press(screen.getByTestId('member-submit-action'));
        // The rows go up, as sync would send them.
        await waitFor(async () => expect((await device.takeUploads()).length).toBeGreaterThan(0));
        await waitFor(() => expect(screen.queryByTestId('member-sheet')).toBeNull());
        const [gus] = await device.rows(`SELECT id, role FROM family_members WHERE name = 'Gus'`);
        expect(gus!.role).toBe('child');
        expect(asked.find(({ path }) => path === '/api/auth/pin')).toMatchObject({ method: 'PUT', body: { familyMemberId: gus!.id, pin: '1212' } });
    });

    it('gives someone another photo, square, and removes the one before', async () => {
        const photoUrls = { '64': 'new/64.png', '320': 'new/320.png', '1200': 'new/1200.png' };
        answers['/api/avatar-variants'] = ({ method }) => ({ status: 200, body: method === 'DELETE' ? { ok: true } : { photoUrls } });
        stood.choosePhoto.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///beach.jpg', width: 400, height: 300 }] });
        await open(dana, <FamilyMembers />);
        await press(button('Edit Fay'));
        await press(button('Change Photo'));
        await press(screen.getByTestId('member-submit-action'));
        await waitFor(() => expect(screen.queryByTestId('member-sheet')).toBeNull());
        expect(stood.cropped).toHaveBeenCalledWith({ originX: 50, originY: 0, width: 300, height: 300 });
        expect(stood.resized.mock.calls.map(([size]) => size.width)).toEqual([64, 320, 1200]);
        const [saved] = await device.rows('SELECT photo_urls FROM family_members WHERE id = ?', [FAY]);
        expect(JSON.parse(saved!.photo_urls as string)).toEqual(photoUrls);
        await waitFor(() => expect(asked.at(-1)).toMatchObject({ method: 'DELETE', body: { keys: ['old/64.png', 'old/320.png', 'old/1200.png'] } }));
        expect(asked[0]!.body).toBeInstanceOf(FormData);
    });

    it('keeps the sheet open with why when the server cannot be reached, and does not add someone twice', async () => {
        stood.choosePhoto.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///beach.jpg', width: 300, height: 300 }] });
        await open(dana, <FamilyMembers />);
        await press(button('Add Member'));
        await write(screen.getByTestId('member-name'), 'Gus');
        await press(button('Add Photo'));
        await press(screen.getByTestId('member-submit-action'));
        await waitFor(() => expect(screen.getByTestId('member-why-not').textContent).toBe('The server did not say.'));
        answers['/api/avatar-variants'] = () => ({ status: 200, body: { photoUrls: { '64': 'a', '320': 'b', '1200': 'c' } } });
        await press(screen.getByTestId('member-submit-action'));
        await waitFor(() => expect(screen.queryByTestId('member-sheet')).toBeNull());
        expect(await device.rows(`SELECT count(*) AS n FROM family_members WHERE name = 'Gus'`)).toEqual([{ n: 1 }]);
    });

    it('keeps the only parent a parent, and deletes someone else once that is confirmed', async () => {
        await open(dana, <FamilyMembers />);
        await press(button('Edit Dana'));
        expect(screen.queryByTestId('member-role-child')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Delete Dana' })).toBeNull();
        expect((screen.getByRole('checkbox', { name: 'Show on the login screen' }) as HTMLInputElement).disabled).toBe(true);
        await press(screen.getByTestId('member-cancel-action'));
        await press(button('Edit Eli'));
        await press(button('Delete Eli'));
        expect(order()).toContain(ELI);
        await answer('Delete');
        await waitFor(() => expect(order()).toEqual([DANA, FAY]));
    });

    it('cannot be changed while the server has paused changes', async () => {
        await open(dana, <FamilyMembers />, { frozen: true });
        for (const name of ['Add Member', 'Edit Eli', 'Move Fay up']) expect(button(name).getAttribute('aria-disabled')).toBe('true');
    });
});

describe('payday', () => {
    const [DISHES, HENS, ENVELOPE, GIFT] = [uuid(21), uuid(22), uuid(23), uuid(24)];
    const LAST_WEEK = `payday-period-${ELI}:2027-03-01`;
    /** Eli is paid $7 for each Monday to Sunday, and did the dishes on five days of last week. Fay earns only rewards. */
    async function lastWeek() {
        const chore = (id: string, title: string, version: Record<string, unknown>) => Promise.all([
            device.receive('chores', [{ id, title, sort_order: 0, exdates: '[]', hide_from_day_list: 0, created_at: '2027-03-01T00:00:00.000Z' }]),
            device.receive('chore_versions', [{
                id: `${id}.2027-03-01`, chore_id: id, effective_from: '2027-03-01', start_date: '2027-03-01', rrule: 'FREQ=DAILY', is_ended: 0, assignee_ids: JSON.stringify([ELI]), rotation_type: 'none', is_joint: 0,
                is_up_for_grabs: 0, reward_type: 'weight', weight: 1, changed_at: '2027-03-01T00:00:00.000Z', ...version,
            }]),
        ]);
        await chore(DISHES, 'Dishes', {});
        await chore(HENS, 'Clean the henhouse', { rrule: null, start_date: '2027-03-06', assignee_ids: JSON.stringify([ELI, FAY]), is_up_for_grabs: 1, reward_type: 'fixed', weight: null, reward_amount: 2, reward_currency: 'USD' });
        const done = (choreId: string, day: string) => ({ id: uuid(100 + Number(day.slice(8)) + (choreId === HENS ? 50 : 0)), chore_id: choreId, completed_by: ELI, marked_by: ELI, date_due: day, completed_at: `${day}T18:00:00.000Z` });
        await device.receive('chore_completions', [...['01', '02', '03', '04', '05'].map((day) => done(DISHES, `2027-03-${day}`)), done(HENS, '2027-03-06')]);
        await device.receive('allowance_terms', [{ id: uuid(30), family_member_id: ELI, version: 1, effective_from: '2027-03-01', amount: 7, unit: 'USD', rrule: 'FREQ=WEEKLY;BYDAY=MO', start_date: '2027-03-01', payout_delay_days: 0, created_at: '2027-03-01T00:00:00.000Z' }]);
        await device.receive('allowance_paydays', [{ id: uuid(31), version: 1, effective_from: '2027-03-01', rrule: 'FREQ=WEEKLY;BYDAY=MO', start_date: '2027-03-01', payout_delay_days: 0, created_at: '2027-03-01T00:00:00.000Z' }]);
        await device.receive('allowance_envelopes', [{ id: ENVELOPE, family_member_id: ELI, name: 'Savings' }]);
        await device.receive('allowance_transactions', [{ id: GIFT, envelope_id: ENVELOPE, transaction_type: 'deposit', amount: 2, currency: 'USD', description: 'For the henhouse', created_at: '2027-03-07T10:00:00.000Z' }]);
    }
    const settling = () => asked.filter(({ path }) => path === '/api/finance/mutations').map(({ body }) => (typeof body === 'string' ? JSON.parse(body) : body));
    const deposited = (repeated = false) => ({ status: 200, body: { ok: true, result: { amountsByCurrency: { USD: 7 }, repeated } } });

    it('shows what a week came to, and pays what is typed instead once an unusual amount is agreed to', async () => {
        answers['/api/finance/mutations'] = () => deposited();
        await open(dana, <Payday />, { prepare: lastWeek });
        const week = within(await screen.findByTestId(LAST_WEEK));
        expect(week.getByText('5 of 7 weight done · 71.4%')).toBeTruthy();
        expect(week.getByText('$5.00')).toBeTruthy();
        expect(week.getByText('Up-for-grabs chores, paid in full')).toBeTruthy();
        expect(week.getByText('$7.00')).toBeTruthy();
        expect(within(screen.getByTestId(`payday-period-${ELI}:2027-03-08`)).getByText('In progress')).toBeTruthy();

        await write(week.getByTestId(`payday-amount-${ELI}:2027-03-01`), '60');
        expect(week.getByText('Edited from $5.00')).toBeTruthy();
        await press(week.getByRole('button', { name: /^Deposit for/ }));
        expect(Alert.alert.mock.calls.at(-1)![0]).toBe('Confirm unusual allowance amount');
        expect(settling()).toEqual([]);

        await write(week.getByTestId(`payday-amount-${ELI}:2027-03-01`), '6');
        await press(week.getByRole('button', { name: /^Deposit for/ }));
        await waitFor(() => expect(settling()).toHaveLength(1));
        expect(settling()[0]).toMatchObject({ operation: 'allowance-settle', memberId: ELI, periods: [{ periodStart: '2027-03-01', periodEnd: '2027-03-07', expected: { USD: 7 }, outcome: 'paid', amount: 8, confirmDebit: false }] });
        await waitFor(() => expect(screen.getAllByText(/Period Deposited/).length).toBeGreaterThan(0));
    });

    it('pays those chosen together, and sends a payment whose answer never came again as itself', async () => {
        await open(dana, <Payday />, { prepare: lastWeek });
        const ready = within(await screen.findByTestId('payday-ready'));
        expect(ready.getByText('1 period · Fixed rewards')).toBeTruthy();
        const pay = () => screen.getByTestId('payday-pay-selected');
        expect(pay().getAttribute('aria-disabled')).toBe('true');
        await press(screen.getByTestId(`payday-choose-${ELI}`));

        answers['/api/finance/mutations'] = () => { throw new TypeError('Network request failed'); };
        await press(pay());
        expect(Alert.alert.mock.calls.at(-1)![1]).toContain('Eli · $7.00. Total $7.00.');
        await answer('Pay selected');
        await waitFor(() => expect(pay().textContent).toBe('Try Again $7.00'));

        answers['/api/finance/mutations'] = () => deposited(true);
        await press(pay());
        await answer('Pay selected');
        await waitFor(() => expect(screen.getByTestId('payday-outcomes').textContent).toBe('Eli: Already recorded. No money moved again.'));
        const [first, second] = settling();
        expect(second.requestId).toBe(first.requestId);
    });

    it('says which deposit paid a reward by hand', async () => {
        answers['/api/finance/mutations'] = () => ({ status: 200, body: { ok: true, result: null } });
        await open(dana, <Payday />, { prepare: lastWeek });
        await press(await screen.findByRole('button', { name: 'A Reward Was Paid by Hand' }));
        expect(screen.getByTestId('reward-why-not').textContent).toBe('Choose the deposit that paid it');
        await press(await screen.findByTestId(`reward-option-${GIFT}`));
        await press(screen.getByTestId('reward-submit-action'));
        await waitFor(() => expect(settling()).toHaveLength(1));
        expect(settling()[0]).toMatchObject({ operation: 'allowance-reward-link', completionId: uuid(156), transactionId: GIFT });
    });

    it('is a parent’s', async () => {
        await open(eli, <Payday />, { prepare: lastWeek });
        expect(screen.getByText(/Log in as a parent to see what everyone has earned/)).toBeTruthy();
        expect(screen.queryByTestId(LAST_WEEK)).toBeNull();
    });
});
