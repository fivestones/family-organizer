// @vitest-environment jsdom

import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Principal } from '@family-organizer/data';
import type { TestDevice } from '@/test/utils/device';
import { openScreenDevice } from '@/test/utils/screen-device';
import { Phone, phoneSession } from '@/test/utils/phone-session';
import { Alert, placed, screen as deviceScreen, scrollTo } from '@/test/utils/react-native';
import { History } from '../../../mobile/src/powersync/tasks/History';
import { Series } from '../../../mobile/src/powersync/tasks/Series';
import { TaskPage } from '../../../mobile/src/powersync/tasks/TaskPage';
import { Tasks } from '../../../mobile/src/powersync/tasks/Tasks';

// The phone's Tasks tab and the pages it leads to, over a real local database. React Native is stood in for, so this is
// what the screens say and do, and not how they look. The web page a response is written in is stood in for as well.

const { router, params, files, pages, recorder } = vi.hoisted(() => ({
    router: { push: vi.fn(), navigate: vi.fn(), back: vi.fn(), setParams: vi.fn() },
    params: { current: {} as Record<string, unknown> },
    files: { pick: vi.fn(), send: vi.fn() },
    /** Every page a rich-text editor was given, in order. */
    pages: [] as string[],
    recorder: { isRecording: false, durationMillis: 0 },
}));
vi.mock('react-native', () => import('@/test/utils/react-native'));
vi.mock('react-native-reanimated', async () => {
    const { View } = await import('@/test/utils/react-native');
    const entrance = { duration: () => undefined };
    return { default: { View }, FadeIn: entrance, FadeOut: entrance };
});
vi.mock('react-native-safe-area-context', async () => ({ SafeAreaView: (await import('@/test/utils/react-native')).View }));
vi.mock('react-native-webview', async () => {
    const { forwardRef, useEffect } = await import('react');
    return {
        WebView: forwardRef(function WebView({ source, onMessage }: any, _ref) {
            useEffect(() => void pages.push(source.html), [source]);
            const tell = (message: unknown) => onMessage({ nativeEvent: { data: JSON.stringify(message) } });
            return <input aria-label="Rich text" onChange={(event) => tell({ type: 'change', html: event.target.value })} />;
        }),
    };
});
vi.mock('expo-audio', () => ({
    RecordingPresets: {},
    requestRecordingPermissionsAsync: async () => ({ granted: true }),
    setAudioModeAsync: async () => undefined,
    useAudioRecorder: () => ({ uri: 'file:///note.m4a', prepareToRecordAsync: async () => undefined, record: vi.fn(), stop: async () => undefined }),
    useAudioRecorderState: () => recorder,
}));
vi.mock('expo-router', () => ({ router, useLocalSearchParams: () => params.current }));
vi.mock('@expo/vector-icons/Ionicons', () => ({ default: () => null }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: async (key: string) => localStorage.getItem(key),
        setItem: async (key: string, value: string) => localStorage.setItem(key, value),
        removeItem: async (key: string) => localStorage.removeItem(key),
    },
}));
vi.mock('../../../mobile/src/lib/attachments', () => ({
    pickAttachmentDocuments: files.pick,
    pickLibraryMedia: files.pick,
    captureCameraImage: files.pick,
    captureCameraVideo: files.pick,
    createRecordedAudioAttachment: (file: object) => ({ name: 'voice.m4a', kind: 'audio', ...file }),
    uploadPendingAttachments: files.send,
}));
vi.mock('../../../mobile/src/components/AttachmentPreviewModal', () => ({ AttachmentPreviewModal: ({ attachment }: any) => (attachment ? <div role="dialog">Showing {attachment.name}</div> : null) }));
vi.mock('../../../mobile/src/components/AvatarPhotoImage', () => ({ AvatarPhotoImage: ({ fallback }: any) => fallback }));
vi.mock('../../../mobile/src/providers/NetworkStatusProvider', () => ({ useNetworkStatus: () => ({ isOnline: true, isOffline: false }) }));
vi.mock('../../../mobile/src/providers/DeviceSessionProvider', () => ({ useDeviceSession: () => ({ clearDeviceSession: vi.fn() }) }));
vi.mock('../../../mobile/src/lib/server-url', () => ({ getServerUrl: () => 'https://family.test' }));
vi.mock('../../../mobile/src/theme/ThemeProvider', async () => {
    const { getThemeColors } = await import('../../../mobile/src/theme/tokens');
    const colors = getThemeColors('classic');
    return { useAppTheme: () => ({ colors, themeName: 'classic' }) };
});

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [DANA, ELI, FAY] = [uuid(1), uuid(2), uuid(3)];
const [DISHES, HENS] = [uuid(11), uuid(12)];
const [READING, WRITING, SAILING, COOP] = [uuid(21), uuid(22), uuid(23), uuid(24)];
const [CHAPTER, PAGE_ONE, PAGE_TWO, BREAK, PAGE_THREE, ESSAY, KNOTS, NEST, REPORT] = [31, 32, 33, 34, 35, 36, 37, 38, 39].map(uuid);
const [SUMMARY, PHOTO] = [uuid(41), uuid(42)];
const HANDED_IN = uuid(51);
const STARS = uuid(61);
const TODAY = '2027-03-10';
const YESTERDAY = '2027-03-09';
const created_at = '2027-03-01T00:00:00.000Z';

let device: TestDevice;
async function open(Page: React.ComponentType, principal: Principal, asked: Record<string, unknown> = {}, prepare?: () => Promise<void>) {
    params.current = asked;
    device = await openScreenDevice(principal, { now: `${TODAY}T12:00:00` });
    await device.receive('settings', [{ id: 'householdTimeZone', value: JSON.stringify(Intl.DateTimeFormat().resolvedOptions().timeZone) }]);
    await device.receive('family_members', [[DANA, 'Dana', 'parent'], [ELI, 'Eli', 'child'], [FAY, 'Fay', 'child']].map(([id, name, role], index) => ({ id, name, role, sort_order: index })));
    const chores = [[DISHES, 'Dishes', ELI], [HENS, 'Feed the hens', FAY]];
    await device.receive('chores', chores.map(([id, title], index) => ({ id, title, sort_order: index, exdates: '[]', hide_from_day_list: 0, created_at })));
    await device.receive('chore_versions', chores.map(([id, , person]) => ({
        id: `${id}.2027-03-01`, chore_id: id, effective_from: '2027-03-01', start_date: '2027-03-01', rrule: 'FREQ=DAILY', is_ended: 0, assignee_ids: JSON.stringify([person]), rotation_type: 'none', is_joint: 0, is_up_for_grabs: 0,
        reward_type: 'weight', weight: 1, changed_at: created_at,
    })));
    await device.receive('grade_types', [{ id: STARS, name: 'Stars', kind: 'stars', low_value: 1, high_value: 5, sort_order: 0, created_at }]);
    const series = (id: string, name: string, more = {}) => ({ id, name, chore_id: DISHES, family_member_id: ELI, work_ahead_allowed: 1, pull_forward_count: 0, created_at, ...more });
    for (const row of [
        series(READING, 'Reading'),
        series(WRITING, 'Writing'),
        series(SAILING, 'Sailing', { start_date: '2027-03-20' }),
        // Nobody's by name, so it is whoever's its chore is.
        series(COOP, 'The coop', { chore_id: HENS, family_member_id: null }),
    ]) await device.receive('task_series', [row]);
    const task = (id: string, task_series_id: string, title: string, sort_order: number, more = {}) => ({ id, task_series_id, title, sort_order, is_day_break: 0, workflow_state: 'not_started', last_active_state: 'not_started', created_at, ...more });
    for (const row of [
        task(CHAPTER, READING, 'Chapter one', 0),
        task(PAGE_ONE, READING, 'Page one', 1, { parent_task_id: CHAPTER, indentation_level: 1, notes: 'See https://books.test/one' }),
        task(PAGE_TWO, READING, 'Page two', 2, { parent_task_id: CHAPTER, indentation_level: 1 }),
        task(BREAK, READING, '', 3, { is_day_break: 1 }),
        task(PAGE_THREE, READING, 'Page three', 4),
        task(REPORT, READING, 'Report', 5, { workflow_state: 'needs_review', last_active_state: 'in_progress' }),
        task(ESSAY, WRITING, 'Essay', 0, { workflow_state: 'done', completed_on: '2027-03-03' }),
        task(KNOTS, SAILING, 'Knots', 0),
        task(NEST, COOP, 'New nest box', 0),
    ]) await device.receive('tasks', [row]);
    await device.receive('task_response_fields', [[SUMMARY, 'rich_text', 'Summary', 1], [PHOTO, 'photo', 'Photo of your notes', 0]].map(([id, type, label, required], index) => ({ id, task_id: REPORT, type, label, required, sort_order: index, created_at })));
    await device.receive('task_updates', [{ id: HANDED_IN, task_id: REPORT, actor_id: ELI, from_state: 'in_progress', to_state: 'needs_review', is_draft: 0, scheduled_for: YESTERDAY, created_at: '2027-03-09T10:00:00.000Z' }]);
    await device.receive('task_response_field_values', [{ id: uuid(52), update_id: HANDED_IN, field_id: SUMMARY, rich_text_content: '<p>A boat &amp; a storm</p>', created_at }]);
    await prepare?.();
    const manager = phoneSession(device, principal);
    render(<Phone manager={manager}><Page /></Phone>);
    await waitFor(() => expect(screen.queryByText(/^Loading/)).toBeNull());
    return manager;
}
const eli: Principal = { type: 'kid', familyMemberId: ELI };
const fay: Principal = { type: 'kid', familyMemberId: FAY };
const dana: Principal = { type: 'parent', familyMemberId: DANA };
const nobody: Principal = { type: 'kid', familyMemberId: null } as Principal;

const press = (element: HTMLElement) => act(async () => void fireEvent.click(element));
const button = (name: string) => screen.getByRole('button', { name });
const write = (element: HTMLElement, value: string) => act(async () => void fireEvent.change(element, { target: { value } }));
const answer = (label: string) => act(async () => Alert.alert.mock.calls.at(-1)![2].find((choice: { text: string }) => choice.text === label).onPress());
const stateOf = async (id: string) => ((await device.rows(`SELECT workflow_state FROM tasks WHERE id = '${id}'`)) as Array<{ workflow_state: string }>)[0]!.workflow_state;
/** In the order they were saved: the device's clock stands still here. */
const updates = () => device.rows('SELECT u.* FROM task_updates u JOIN ps_data__task_updates d ON d.id = u.id ORDER BY d.rowid') as Promise<Array<Record<string, unknown>>>;
const inSeries = (name: string) => within(screen.getByTestId(name));

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TODAY}T12:00:00`) });
    localStorage.clear();
    pages.length = 0;
    Object.assign(recorder, { isRecording: false, durationMillis: 0 });
    vi.clearAllMocks();
    files.send.mockImplementation(async (picked: Array<{ name: string }>, createId: () => string) => picked.map(({ name }) => ({ id: createId(), name, type: 'image/png', url: `/files/${name}`, sizeBytes: 5 })));
});
afterEach(async () => {
    cleanup();
    Object.assign(deviceScreen, { width: 393, height: 852 });
    vi.useRealTimers();
    await device.close();
});

describe('the Tasks tab on the phone', () => {
    it('still shows today’s tasks past midnight, until the family’s day ends', async () => {
        // The household's day ends at three in the morning unless a parent says otherwise.
        vi.setSystemTime(new Date('2027-03-11T01:30:00'));
        await open(Tasks, eli);
        expect(screen.getByTestId('tasks-date-picker')).toHaveAccessibleName(/March 10/);
        expect(inSeries(`tasks-series-${READING}`).getByText('Page one')).toBeInTheDocument();
    });

    const cards = () => screen.getAllByTestId(/^tasks-series-/).map((card) => card.getAttribute('data-testid')!.replace('tasks-series-', ''));

    it('shows a kid the series they are on, and the others when asked', async () => {
        await open(Tasks, eli);
        expect(screen.getByText("Eli's tasks")).toBeInTheDocument();
        expect(cards()).toEqual([READING]);
        const reading = inSeries(`tasks-series-${READING}`);
        expect(reading.getByText('Tasks 0/4')).toBeInTheDocument();
        expect(reading.getByText('Days 0/2')).toBeInTheDocument();
        expect(reading.getByText('Page one')).toBeInTheDocument();
        expect(reading.queryByText('Page three')).toBeNull();
        await press(screen.getByTestId('tasks-filter-button'));
        await press(screen.getByTestId('tasks-filter-all'));
        expect(cards()).toEqual([READING, SAILING, WRITING]);
    });

    it('gives a series nobody was named for to whoever its chore is', async () => {
        await open(Tasks, fay);
        expect(cards()).toEqual([COOP]);
    });

    it('opens on what another tab asked for, whatever the filter was', async () => {
        await open(Tasks, dana, { memberId: ELI, scrollToSeriesId: WRITING });
        await waitFor(() => expect(cards()).toContain(WRITING));
        expect(screen.getByText("Eli's tasks")).toBeInTheDocument();
        expect(router.setParams).toHaveBeenCalledWith({ memberId: undefined, scrollToSeriesId: undefined, scrollToTaskId: undefined });
        await waitFor(() => expect(scrollTo).toHaveBeenCalled());
    });

    it('leads to the checklist, the history and a task, on the day it is showing', async () => {
        await open(Tasks, eli);
        await press(screen.getByTestId(`tasks-tab-open-checklist-${READING}`));
        expect(router.push).toHaveBeenLastCalledWith({ pathname: '/task-series/series', params: { seriesId: READING, date: TODAY, memberId: ELI } });
        await press(screen.getByTestId(`tasks-tab-open-history-${READING}`));
        expect(router.push).toHaveBeenLastCalledWith({ pathname: '/task-series/history', params: { seriesId: READING, taskId: '', title: 'Reading' } });
        await press(screen.getByTestId(`tasks-task-${PAGE_TWO}`));
        expect(router.push).toHaveBeenLastCalledWith({ pathname: '/task-series/task', params: { taskId: PAGE_TWO, seriesId: READING, date: TODAY, review: '' } });
    });

    it('tells a parent, before the day’s tasks are done, that the next ones can be done after them', async () => {
        const later = 'Once today’s tasks are done, tomorrow’s tasks can be done today too.';
        await open(Tasks, dana, { memberId: ELI });
        expect(await screen.findByText(later)).toBeInTheDocument();
        expect(screen.queryByTestId(`pull-forward-${READING}`)).toBeNull();

        cleanup();
        await device.close();
        await open(Tasks, eli);
        expect(cards()).toEqual([READING]);
        expect(screen.queryByText(later)).toBeNull();
    });

    /** The day's sitting done, and two more to come. */
    const finishToday = async () => {
        const row = (id: string, title: string, sort_order: number, more = {}) => ({ id, task_series_id: READING, title, sort_order, is_day_break: 0, workflow_state: 'not_started', last_active_state: 'not_started', created_at, ...more });
        const done = { workflow_state: 'done', completed_on: TODAY };
        for (const task of [
            row(CHAPTER, 'Chapter one', 0, done),
            row(PAGE_ONE, 'Page one', 1, { ...done, parent_task_id: CHAPTER }),
            row(PAGE_TWO, 'Page two', 2, { ...done, parent_task_id: CHAPTER }),
            row(uuid(44), '', 6, { is_day_break: 1 }),
            row(uuid(45), 'Page four', 7),
        ]) await device.receive('tasks', [task]);
    };
    const pulled = () => device.rows(`SELECT pull_forward_count, pulled_forward_on FROM task_series WHERE id = '${READING}'`);

    it.each([['a parent', dana], ['the child themselves', eli]])('lets %s do the next tasks today once the day’s are done, and put them back', async (_who, person) => {
        await open(Tasks, person, { memberId: ELI }, finishToday);
        const offer = within(await screen.findByTestId(`pull-forward-${READING}`));
        expect(offer.getByText('That’s everything for today.')).toBeInTheDocument();
        await press(offer.getByRole('button', { name: 'Do tomorrow’s tasks today' }));
        expect(await screen.findByText('Tomorrow’s tasks are part of today now.')).toBeInTheDocument();
        expect(await pulled()).toEqual([{ pull_forward_count: 1, pulled_forward_on: TODAY }]);
        expect(await device.rows(`SELECT action_type, actor_id FROM history_events`)).toEqual([{ action_type: 'task_series_pull_forward', actor_id: person.familyMemberId }]);
        expect(await screen.findByTestId(`tasks-task-${PAGE_THREE}`)).toBeInTheDocument();
        await press(screen.getByRole('button', { name: 'Put them back' }));
        expect(await screen.findByRole('button', { name: 'Do tomorrow’s tasks today' })).toBeInTheDocument();
        expect(await pulled()).toMatchObject([{ pull_forward_count: 0 }]);
    });

    it('leaves that to them: not for a brother or sister, and with nobody logged in only once they say who they are', async () => {
        await open(Tasks, fay, { memberId: ELI }, finishToday);
        expect(cards()).toEqual([READING]);
        expect(screen.queryByTestId(`pull-forward-${READING}`)).toBeNull();

        cleanup();
        await device.close();
        await open(Tasks, { type: 'kid', familyMemberId: null }, { memberId: ELI }, finishToday);
        await press(await screen.findByRole('button', { name: 'Do tomorrow’s tasks today' }));
        const names = within(screen.getByRole('dialog'));
        expect(names.getByText('Who’s getting ahead?')).toBeInTheDocument();
        expect(names.getByText('Reading is Eli’s series.')).toBeInTheDocument();
        await press(names.getByRole('button', { name: 'Eli' }));
        expect(await screen.findByText('Tomorrow’s tasks are part of today now.')).toBeInTheDocument();
        expect(await device.rows(`SELECT actor_id FROM history_events`)).toEqual([{ actor_id: ELI }]);
    });

    it('offers it where the last task was finished, on the series’ page and on the task’s own', async () => {
        await open(Series, eli, { seriesId: READING, date: TODAY }, finishToday);
        expect(await screen.findByRole('button', { name: 'Do tomorrow’s tasks today' })).toBeInTheDocument();
        cleanup();
        await device.close();
        await open(TaskPage, eli, { taskId: PAGE_TWO, seriesId: READING, date: TODAY }, finishToday);
        expect(await screen.findByRole('button', { name: 'Do tomorrow’s tasks today' })).toBeInTheDocument();
        // Yesterday's page is not where to get ahead of today.
        cleanup();
        await device.close();
        await open(TaskPage, eli, { taskId: PAGE_TWO, seriesId: READING, date: YESTERDAY }, finishToday);
        expect(screen.queryByTestId(`pull-forward-${READING}`)).toBeNull();
    });
});

/** What was given with the chapter, which is for the pages in it. */
const giveSheet = async () => void (await device.receive('task_attachments', [{ id: uuid(71), task_id: CHAPTER, name: 'Exercises.pdf', type: 'application/pdf', url: 'files/exercises.pdf', created_at }]));

describe('the page for one series', () => {
    const asked = { seriesId: READING, date: TODAY };

    it('has no tasks on a day its chore is not due, and offers the next ones early', async () => {
        await open(Series, eli, asked, async () => {
            await device.receive('chore_versions', [{ id: `${DISHES}.2027-03-01`, chore_id: DISHES, effective_from: '2027-03-01', start_date: '2027-03-01', rrule: 'FREQ=WEEKLY;BYDAY=TH', is_ended: 0, assignee_ids: JSON.stringify([ELI]), rotation_type: 'none', is_joint: 0, is_up_for_grabs: 0, reward_type: 'weight', weight: 1, changed_at: created_at }]);
        });
        const active = inSeries('series-active');
        expect(active.getByText('No active tasks are scheduled right now.')).toBeInTheDocument();
        expect(active.queryByText('Page one')).toBeNull();
        await press(active.getByRole('button', { name: 'Do tomorrow’s tasks today' }));
        expect(await active.findByText('Page one')).toBeInTheDocument();
        // Those, and no more than those.
        expect(active.queryByText('Page three')).toBeNull();
        await press(active.getByRole('button', { name: 'Put them back' }));
        await waitFor(() => expect(active.queryByText('Page one')).toBeNull());
    });

    it('has the files given with a heading', async () => {
        await open(Series, eli, asked, giveSheet);
        await press(inSeries('series-active').getByRole('button', { name: 'Exercises.pdf' }));
        expect(screen.getByRole('dialog')).toHaveTextContent('Showing Exercises.pdf');
    });

    it('lists the day’s tasks under their heading, with their links, and the rest by where they are', async () => {
        await open(Series, eli, asked);
        const active = inSeries('series-active');
        expect(active.getByText('Chapter one')).toBeInTheDocument();
        expect(active.getByText('0% complete')).toBeInTheDocument();
        await press(active.getByRole('button', { name: 'Open link' }));
        const { Linking } = await import('@/test/utils/react-native');
        expect(Linking.openURL).toHaveBeenCalledWith('https://books.test/one');
        const waiting = inSeries('series-needs_review');
        expect(waiting.getByText('A boat & a storm')).toBeInTheDocument();
        // Only a parent approves.
        expect(waiting.queryByRole('button', { name: 'Approve Report' })).toBeNull();
    });

    it('moves a task on and back', async () => {
        await open(Series, eli, asked);
        await press(button('Start Page one'));
        await waitFor(() => expect(screen.queryByRole('button', { name: 'Start Page one' })).toBeNull());
        expect(await stateOf(PAGE_ONE)).toBe('in_progress');
        await press(button('Mark Page one done'));
        await waitFor(() => expect(inSeries('series-done').getByText('Page one')).toBeInTheDocument());
        expect(screen.getByText('50% complete')).toBeInTheDocument();
        await press(button('Mark Page one not done'));
        await waitFor(() => expect(screen.queryByTestId('series-done')).toBeNull());
        expect(await stateOf(PAGE_ONE)).toBe('in_progress');
        expect((await updates()).slice(1)).toMatchObject([{ actor_id: ELI, affected_person_id: ELI, scheduled_for: TODAY, to_state: 'in_progress' }, { to_state: 'done' }, { to_state: 'in_progress' }]);
    });

    it('sends someone to the task’s page when it asks for a response first', async () => {
        const ask = () => device.receive('task_response_fields', [{ id: uuid(43), task_id: PAGE_TWO, type: 'rich_text', label: 'What happened?', required: 1, sort_order: 0, created_at }]);
        await open(Series, eli, asked, ask);
        await press(button('Mark Page two done'));
        expect(Alert.alert).toHaveBeenLastCalledWith('A response is needed first', expect.any(String), expect.anything());
        expect(await stateOf(PAGE_TWO)).toBe('not_started');
        await answer('Open Task');
        expect(router.push).toHaveBeenLastCalledWith(expect.objectContaining({ pathname: '/task-series/task', params: expect.objectContaining({ taskId: PAGE_TWO }) }));
    });

    it('lets a parent approve, and takes them to what is not here yet', async () => {
        await open(Series, dana, asked);
        await press(button('Approve Report'));
        await waitFor(() => expect(screen.queryByTestId('series-needs_review')).toBeNull());
        expect(await stateOf(REPORT)).toBe('done');
        expect((await updates()).at(-1)).toMatchObject({ actor_id: DANA, affected_person_id: ELI });
        await press(button('Edit'));
        expect(router.push).toHaveBeenLastCalledWith(`/more/task-series/${READING}`);
    });

    it('leaves a past day to a parent', async () => {
        await open(Series, eli, { ...asked, date: YESTERDAY });
        expect(screen.getByText('Only a parent can change a past day.')).toBeInTheDocument();
        expect(button('Restore Report')).toHaveAttribute('aria-disabled', 'true');
        await press(button('Restore Report'));
        expect(await stateOf(REPORT)).toBe('needs_review');
    });

    it('asks who is doing a task when nobody is logged in, and asks them to log in for a discussion', async () => {
        await open(Series, nobody, asked);
        await press(button('Start Page one'));
        expect(screen.getByText('Page one is Eli’s task.')).toBeInTheDocument();
        await press(within(screen.getByRole('dialog')).getByRole('button', { name: /Fay/ }));
        await waitFor(async () => expect(await stateOf(PAGE_ONE)).toBe('in_progress'));
        expect((await updates()).at(-1)).toMatchObject({ actor_id: FAY, affected_person_id: ELI });
        expect(screen.queryByRole('dialog')).toBeNull();
        await press(button('Discuss this'));
        expect(screen.getByRole('dialog')).toBeInTheDocument();
        expect(router.push).not.toHaveBeenCalled();
    });
});

describe('a series opened to see one of its tasks', () => {
    const PAGE = { seriesId: READING, at: `task:${PAGE_THREE}`, from: 'Eli' };

    it('scrolls to it among all of them and flashes it once, whatever day it is for', async () => {
        placed.set(`series-task-${PAGE_THREE}`, [1400, 44]);
        await open(Series, eli, PAGE);
        const every = inSeries('series-every-task');
        expect(every.getAllByRole('button', { name: /^Open / }).map((each) => each.textContent)).toEqual(['Chapter one', 'Page one', 'Page two', 'Page three', 'Report']);
        expect(await screen.findByTestId('pointed-out')).toBeInTheDocument();
        expect(within(screen.getByTestId(`series-task-${PAGE_THREE}`)).getByTestId('pointed-out')).toBeInTheDocument();
        expect(scrollTo).toHaveBeenLastCalledWith({ y: 1280, animated: true });
        await waitFor(() => expect(screen.queryByTestId('pointed-out')).toBeNull(), { timeout: 3000 });
        // The way back says where it goes.
        await press(button('Back to Eli'));
        expect(router.back).toHaveBeenCalled();
    });

    it('says how many messages there are about each, which lead to them', async () => {
        await open(Series, eli, PAGE, async () => {
            await device.receive('message_threads', [{ id: uuid(71), thread_type: 'direct', title: 'Dana & Eli', created_at }]);
            await device.receive('message_thread_members', [DANA, ELI].map((person) => ({ id: `${uuid(71)}.${person}`, thread_id: uuid(71), family_member_id: person, member_role: 'member', is_archived: 0, joined_at: created_at })));
            await device.receive('messages', [72, 73].map((n) => ({ id: uuid(n), thread_id: uuid(71), author_id: DANA, body: 'How is it?', importance: 'normal', is_system: 0, created_at, about: `task:${PAGE_THREE}`, about_name: 'Page three', about_within: JSON.stringify([`series:${READING}`]) })));
        });
        const count = await inSeries('series-every-task').findByRole('button', { name: '2 messages about Page three' });
        await press(count);
        expect(router.push).toHaveBeenLastCalledWith({ pathname: '/about', params: { address: `task:${PAGE_THREE}`, name: 'Page three', within: '', discuss: '1' } });
    });
});

describe('the page for one task', () => {
    it('has what was given with the heading it is under', async () => {
        await open(TaskPage, eli, { taskId: PAGE_TWO, seriesId: READING, date: TODAY }, giveSheet);
        const heading = inSeries(`task-heading-${CHAPTER}`);
        expect(heading.getByText('Chapter one')).toBeInTheDocument();
        await press(heading.getByRole('button', { name: 'Open Exercises.pdf' }));
        expect(screen.getByRole('dialog')).toHaveTextContent('Showing Exercises.pdf');
    });

    const asked = { taskId: REPORT, seriesId: READING, date: TODAY };
    const save = () => press(button('Save task update'));
    const note = () => screen.getByLabelText('Note') as HTMLInputElement;

    it('hands in a new response and leaves the one before it as it was', async () => {
        await open(TaskPage, eli, asked);
        await screen.findByLabelText('Note');
        // The editor opens on what was handed in last, and is not started over while it is being written in.
        expect(pages).toHaveLength(1);
        expect(pages[0]).toContain('A boat');
        await write(screen.getByLabelText('Rich text'), '<p>A boat, a storm</p>');
        await write(screen.getByLabelText('Rich text'), '<p>A boat, a storm, a shore</p>');
        expect(pages).toHaveLength(1);
        files.pick.mockResolvedValue([{ name: 'notes.png', kind: 'image', uri: 'file:///notes.png' }]);
        await press(button('Library for Photo of your notes'));
        await press(await screen.findByRole('button', { name: 'Open notes.png' }));
        expect(screen.getByRole('dialog')).toHaveTextContent('Showing notes.png');
        await write(note(), 'Second try');
        await save();
        await waitFor(() => expect(Alert.alert).toHaveBeenLastCalledWith('Task updated', expect.any(String)));
        const [, latest] = await updates();
        expect(latest).toMatchObject({ actor_id: ELI, to_state: 'needs_review', note: 'Second try', reply_to_id: null });
        const values = await device.rows('SELECT update_id, field_id, rich_text_content, file_url FROM task_response_field_values');
        expect(values).toHaveLength(3);
        expect(values).toEqual(expect.arrayContaining([
            { update_id: HANDED_IN, field_id: SUMMARY, rich_text_content: '<p>A boat &amp; a storm</p>', file_url: null },
            { update_id: latest!.id, field_id: SUMMARY, rich_text_content: '<p>A boat, a storm, a shore</p>', file_url: null },
            { update_id: latest!.id, field_id: PHOTO, rich_text_content: null, file_url: '/files/notes.png' },
        ]));
        expect(note().value).toBe('');
    });

    it('will not finish a task without the response it asks for, and sends it for review with one', async () => {
        const withoutResponse = () => device.receive('task_response_field_values', [{ id: uuid(52), update_id: HANDED_IN, field_id: SUMMARY, rich_text_content: null, created_at }]);
        await open(TaskPage, eli, asked, withoutResponse);
        await screen.findByLabelText('Note');
        await press(button('Set task state to Done'));
        expect(screen.getByText(/^Required response fields are not filled/)).toBeInTheDocument();
        await save();
        expect(await updates()).toHaveLength(1);
        await write(screen.getByLabelText('Rich text'), '<p>Done now</p>');
        expect(button('Save task update')).toHaveTextContent('Submit as Needs review');
    });

    it('lets a parent answer a response with a grade, and keeps the response where it was', async () => {
        await open(TaskPage, dana, { ...asked, review: '1' });
        await write(await screen.findByLabelText('Feedback'), 'Lovely');
        // Once the family's grades have been read.
        await press(await screen.findByRole('button', { name: 'Add grade' }));
        await write(screen.getByLabelText('Grade'), 'five');
        expect(screen.getByText('A grade is a number.')).toBeInTheDocument();
        await write(screen.getByLabelText('Grade'), '5');
        await press(button('Set task state to Approve'));
        await save();
        await waitFor(async () => expect(await updates()).toHaveLength(2));
        expect((await updates())[1]).toMatchObject({ actor_id: DANA, affected_person_id: ELI, reply_to_id: HANDED_IN, to_state: 'done', note: 'Lovely', grade_numeric_value: 5, grade_type_id: STARS });
        expect(await device.rows('SELECT update_id FROM task_response_field_values')).toEqual([{ update_id: HANDED_IN }]);
        expect((await screen.findAllByText('Grade: 5/5')).length).toBeGreaterThan(0);
        expect(screen.getAllByText('Lovely').length).toBeGreaterThan(0);
    });

    it('sends evidence with the update, and says so when a file could not be sent', async () => {
        await open(TaskPage, eli, { ...asked, taskId: PAGE_ONE });
        await screen.findByLabelText('Note');
        files.pick.mockResolvedValue([{ name: 'page.png', kind: 'image', uri: 'file:///page.png' }]);
        await press(button('Add Photo'));
        files.send.mockRejectedValueOnce(new Error('Upload failed for page.png'));
        await save();
        expect(Alert.alert).toHaveBeenLastCalledWith('Unable to update task', 'Upload failed for page.png');
        expect(await updates()).toHaveLength(1);
        // Still there to try again.
        await save();
        await waitFor(async () => expect(await updates()).toHaveLength(2));
        expect(await device.rows('SELECT name, url FROM task_update_attachments')).toEqual([{ name: 'page.png', url: '/files/page.png' }]);
        expect(screen.getByText('Attach photos, documents, audio, or video for this update.')).toBeInTheDocument();
    });

    it('keeps what someone was writing for them, and not for the next person', async () => {
        await open(TaskPage, eli, { ...asked, taskId: PAGE_ONE });
        await write(await screen.findByLabelText('Note'), 'Half a thought');
        await waitFor(() => expect(localStorage).toHaveLength(1), { timeout: 2000 });
        cleanup();
        await device.close();
        await open(TaskPage, fay, { ...asked, taskId: PAGE_ONE });
        expect((await screen.findByLabelText('Note') as HTMLInputElement).value).toBe('');
        cleanup();
        await device.close();
        await open(TaskPage, eli, { ...asked, taskId: PAGE_ONE });
        expect((await screen.findByLabelText('Note') as HTMLInputElement).value).toBe('Half a thought');
    });

    it('takes what was written along when someone says who they are to save it', async () => {
        const manager = await open(TaskPage, nobody, { ...asked, taskId: PAGE_ONE });
        await write(await screen.findByLabelText('Note'), 'All read');
        await save();
        await press(within(screen.getByRole('dialog')).getByRole('button', { name: /Eli/ }));
        await waitFor(async () => expect(await updates()).toHaveLength(2));
        expect((await updates())[1]).toMatchObject({ actor_id: ELI, note: 'All read' });
        await waitFor(() => expect(note().value).toBe(''));
        // Someone else picked on the same device starts with nothing, and Eli’s next words wait for Eli.
        await write(note(), 'And another thing');
        await waitFor(() => expect(localStorage).toHaveLength(1), { timeout: 2000 });
        await act(async () => manager.pick(FAY));
        await waitFor(() => expect(note().value).toBe(''));
        await act(async () => manager.pick(ELI));
        await waitFor(() => expect(note().value).toBe('And another thing'));
    });

    it('gives the editor nothing that could run', async () => {
        const nasty = () => device.receive('task_response_field_values', [{ id: uuid(52), update_id: HANDED_IN, field_id: SUMMARY, rich_text_content: '</script><script>alert(1)</script>', created_at }]);
        await open(TaskPage, eli, asked, nasty);
        await waitFor(() => expect(pages).toHaveLength(1));
        expect(pages[0]).not.toContain('<script>alert(1)');
        expect(pages[0]).toMatch(/script-src 'nonce-/);
    });

    it('says so when the task is gone', async () => {
        await open(TaskPage, eli, { taskId: uuid(99) });
        expect(screen.getByText(/could not be found/)).toBeInTheDocument();
    });
});

describe('the history page', () => {
    const event = (n: number, more: Record<string, unknown>) => ({ id: uuid(n), domain: 'tasks', action_type: 'task_progress_updated', source: 'manual', actor_id: ELI, metadata: '{}', ...more });

    it('shows only what happened to the series, or to the task, with nothing left as code', async () => {
        const happened = () => device.receive('history_events', [
            event(71, { summary: 'Moved "Page one" to In progress', task_series_id: READING, task_id: PAGE_ONE, occurred_at: '2027-03-09T09:00:00.000Z', metadata: JSON.stringify({ fromState: 'not_started', toState: 'in_progress', note: 'Begun' }) }),
            event(72, { summary: 'Marked "Page two" done', task_series_id: READING, task_id: PAGE_TWO, occurred_at: '2027-03-09T10:00:00.000Z' }),
            event(73, { summary: 'Marked "Essay" done', task_series_id: WRITING, task_id: ESSAY, occurred_at: '2027-03-09T11:00:00.000Z' }),
        ]);
        await open(History, eli, { seriesId: READING, title: 'Reading' }, happened);
        expect(await screen.findByText('2 events')).toBeInTheDocument();
        expect(screen.queryByText('Marked "Essay" done')).toBeNull();
        expect(screen.getByText(/^by Eli • .+ • Not started → In progress$/)).toBeInTheDocument();
        expect(screen.getByText('Begun')).toBeInTheDocument();
        expect(screen.queryByText(/[{}]/)).toBeNull();

        cleanup();
        await device.close();
        await open(History, eli, { seriesId: READING, taskId: PAGE_TWO, title: 'Page two' }, happened);
        expect(await screen.findByText('1 event')).toBeInTheDocument();
    });
});
