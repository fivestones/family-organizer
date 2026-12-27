// @vitest-environment jsdom

import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Principal } from '@family-organizer/data';
import type { TestDevice } from '@/test/utils/device';
import { openScreenDevice } from '@/test/utils/screen-device';
import { Phone, phoneSession } from '@/test/utils/phone-session';
import { Alert, AppState } from '@/test/utils/react-native';
import { TaskSeriesEditor } from '../../../mobile/src/powersync/more/task-series/Editor';
import { TaskSeriesManager } from '../../../mobile/src/powersync/more/task-series/Manager';
import { TaskReview } from '../../../mobile/src/powersync/more/task-series/Review';

// The phone's pages for looking after task series, over a real local database.

const stood = vi.hoisted(() => ({ push: vi.fn(), params: {} as Record<string, string>, pick: vi.fn(async (): Promise<unknown[]> => []), upload: vi.fn(async (files: any[]) => files.map((file, index) => ({ ...file, id: `00000000-0000-4000-8000-0000000009${index}0`, url: `files/${file.name}` }))) }));
vi.mock('expo-router', () => ({ router: { push: stood.push, navigate: vi.fn(), back: vi.fn(), canGoBack: () => true }, useLocalSearchParams: () => stood.params }));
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
vi.mock('../../../mobile/src/lib/attachments', () => ({ pickAttachmentDocuments: stood.pick, uploadPendingAttachments: stood.upload }));
vi.mock('../../../mobile/src/providers/DeviceSessionProvider', () => ({ useDeviceSession: () => ({ clearDeviceSession: vi.fn() }) }));
vi.mock('../../../mobile/src/lib/server-url', () => ({ getServerUrl: () => 'https://family.test' }));
vi.mock('../../../mobile/src/components/AvatarPhotoImage', () => ({ AvatarPhotoImage: ({ fallback }: any) => fallback }));
vi.mock('../../../mobile/src/components/AttachmentPreviewModal', () => ({ AttachmentPreviewModal: ({ attachment }: any) => (attachment ? <div data-testid="preview">{attachment.name}</div> : null) }));
vi.mock('../../../mobile/src/providers/NetworkStatusProvider', () => ({ useNetworkStatus: () => ({ isOnline: true, isOffline: false }) }));
vi.mock('../../../mobile/src/theme/ThemeProvider', async () => {
    const { getThemeColors } = await import('../../../mobile/src/theme/tokens');
    const colors = getThemeColors('classic');
    return { useAppTheme: () => ({ colors, themeName: 'classic' }) };
});

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [DANA, ELI, STUDY, READING, WRITING, CHAPTER, PAGE_ONE, PAGE_TWO, BREAK, REPORT, ESSAY, HANDED_IN, GRADES] = Array.from({ length: 13 }, (_, index) => uuid(index + 1)) as string[];
const TODAY = '2027-03-10';
const dana: Principal = { type: 'parent', familyMemberId: DANA };
const eli: Principal = { type: 'kid', familyMemberId: ELI };
const created_at = '2027-03-01T00:00:00.000Z';

let device: TestDevice;

/** Reading, two sittings into its first week with a report handed in, and Writing, which nobody has begun. */
async function open(principal: Principal, page: React.ReactNode, { params = {}, frozen = false } = {}) {
    stood.params = params;
    device = await openScreenDevice(principal, { now: `${TODAY}T12:00:00` });
    await device.receive('settings', [{ id: 'householdTimeZone', value: JSON.stringify(Intl.DateTimeFormat().resolvedOptions().timeZone) }]);
    await device.receive('family_members', [[DANA, 'Dana', 'parent'], [ELI, 'Eli', 'child']].map(([id, name, role], index) => ({ id, name, role, sort_order: index })));
    await device.receive('chores', [{ id: STUDY, title: 'Study', sort_order: 0, exdates: '[]', hide_from_day_list: 0, created_at }]);
    await device.receive('chore_versions', [{ id: `${STUDY}.2027-03-01`, chore_id: STUDY, effective_from: '2027-03-01', start_date: '2027-03-01', rrule: 'FREQ=DAILY', is_ended: 0, assignee_ids: JSON.stringify([ELI]), rotation_type: 'none', is_joint: 0, is_up_for_grabs: 0, reward_type: 'weight', weight: 1, changed_at: created_at }]);
    for (const row of [
        { id: READING, name: 'Reading', description: 'A chapter a week', family_member_id: ELI, chore_id: STUDY, start_date: '2027-03-08', created_at, updated_at: '2027-03-09T00:00:00.000Z' },
        { id: WRITING, name: 'Writing', created_at, updated_at: created_at },
    ]) await device.receive('task_series', [row]);
    const task = (id: string, task_series_id: string, title: string, sort_order: number, more = {}) => ({ id, task_series_id, title, sort_order, indentation_level: 0, is_day_break: 0, workflow_state: 'not_started', last_active_state: 'not_started', created_at, ...more });
    for (const row of [
        task(CHAPTER, READING, 'Chapter one', 0),
        task(PAGE_ONE, READING, 'Page one', 1, { parent_task_id: CHAPTER, indentation_level: 1, workflow_state: 'done', completed_on: '2027-03-08', completed_at: '2027-03-08T12:00:00.000Z' }),
        task(PAGE_TWO, READING, 'Page two', 2, { parent_task_id: CHAPTER, indentation_level: 1 }),
        task(BREAK, READING, '', 3, { is_day_break: 1 }),
        task(REPORT, READING, 'Report', 4, { workflow_state: 'needs_review', last_active_state: 'in_progress' }),
        task(ESSAY, WRITING, 'Essay', 0),
    ]) await device.receive('tasks', [row]);
    await device.receive('task_updates', [{ id: HANDED_IN, task_id: REPORT, actor_id: ELI, from_state: 'in_progress', to_state: 'needs_review', note: 'All done', is_draft: 0, scheduled_for: '2027-03-09', created_at: '2027-03-09T10:00:00.000Z' }]);
    await device.receive('grade_types', [{ id: GRADES, name: 'Letters', kind: 'letter', high_value: 100, low_value: 0, high_label: 'A', low_label: 'F', steps: JSON.stringify([{ label: 'A', value: 100 }, { label: 'B', value: 80 }]), is_default: 1, sort_order: 0 }]);
    render(<Phone manager={phoneSession(device, principal)} frozen={frozen}>{page}</Phone>);
    await waitFor(() => expect(screen.queryByText(/^Loading/)).toBeNull());
}

const press = (element: HTMLElement) => act(async () => void fireEvent.click(element));
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const write = (label: string | RegExp, value: string) => act(async () => void fireEvent.change(screen.getByLabelText(label), { target: { value } }));
const answer = (label: string) => act(async () => Alert.alert.mock.calls.at(-1)![2].find((choice: { text: string }) => choice.text === label).onPress());
/** Putting the app away saves at once, which these do not have to wait a second for. */
const leaveApp = () => act(async () => AppState.change('background'));
const linesOf = (seriesId: string) => device.rows(`SELECT title, indentation_level AS level, is_day_break AS broken FROM tasks WHERE task_series_id = '${seriesId}' ORDER BY sort_order`);
const taskOf = async (id: string) => (await device.rows(`SELECT * FROM tasks WHERE id = '${id}'`))[0] as Record<string, unknown>;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TODAY}T12:00:00`) });
    vi.clearAllMocks();
});
afterEach(async () => {
    cleanup();
    await device.close();
    vi.useRealTimers();
});

it.each([['the manager', <TaskSeriesManager key="m" />], ['the review', <TaskReview key="r" />], ['the editor', <TaskSeriesEditor key="e" />]])('keeps %s for parents', async (_name, page) => {
    await open(eli, page, { params: { seriesId: READING } });
    expect(button('Continue as parent')).toBeTruthy();
    expect(screen.queryByText('Reading')).toBeNull();
});

describe('the manager', () => {
    it('shows how each series is going, the last changed first, and only those asked for', async () => {
        await open(dana, <TaskSeriesManager />);
        const cards = screen.getAllByTestId(/^task-series-0/);
        expect(cards.map((card) => card.getAttribute('data-testid'))).toEqual([`task-series-${READING}`, `task-series-${WRITING}`]);
        const reading = within(cards[0]!);
        expect(reading.getByText('Eli • Study')).toBeTruthy();
        expect(reading.getByText('In Progress')).toBeTruthy();
        expect(reading.getByText('0/2')).toBeTruthy();

        await press(button('Pending'));
        expect(screen.queryByTestId(`task-series-${READING}`)).toBeNull();
        await press(button('All'));
        await press(button('Edit: Reading'));
        expect(stood.push).toHaveBeenCalledWith(`/sync/more/task-series/${READING}`);
    });

    it('copies a series and opens the copy', async () => {
        await open(dana, <TaskSeriesManager />);
        await press(button('Duplicate: Writing'));
        await waitFor(() => expect(stood.push).toHaveBeenCalledTimes(1));
        const [copy] = await device.rows(`SELECT id FROM task_series WHERE id NOT IN ('${READING}', '${WRITING}')`) as Array<{ id: string }>;
        expect(stood.push).toHaveBeenCalledWith(`/sync/more/task-series/${copy!.id}`);
    });

    it('deletes those chosen, once asked', async () => {
        await open(dana, <TaskSeriesManager />);
        await press(screen.getByRole('checkbox', { name: 'Select Writing' }));
        await press(button('Delete 1 Selected'));
        expect(Alert.alert.mock.calls[0]![1]).toContain('“Writing” and all its tasks');
        await answer('Delete');
        await waitFor(() => expect(screen.queryByTestId(`task-series-${WRITING}`)).toBeNull());
        expect(await linesOf(WRITING)).toEqual([]);
        expect(await linesOf(READING)).toHaveLength(5);
    });
});

describe('the review', () => {
    it('approves what was handed in, with a grade', async () => {
        await open(dana, <TaskReview />);
        await press(button('To Review'));
        const card = within(screen.getByTestId(`review-task-${REPORT}`));
        expect(card.getByText('Eli • Reading')).toBeTruthy();
        expect(card.getByText('All done')).toBeTruthy();
        await press(card.getByRole('button', { name: 'Approve Report with A' }));
        await waitFor(() => expect(screen.getByText('Nothing is waiting for you')).toBeTruthy());
        expect((await taskOf(REPORT)).workflow_state).toBe('done');
        expect(await device.rows(`SELECT grade_display_value, grade_type_id FROM task_updates WHERE task_id = '${REPORT}' AND to_state = 'done'`)).toEqual([{ grade_display_value: 'A', grade_type_id: GRADES }]);
    });

    it('puts a late task out of the way until a day, and back', async () => {
        await open(dana, <TaskReview />);
        await press(button('Note Page two until a day'));
        await press(screen.getByTestId('note-until-submit-action'));
        await waitFor(() => expect(screen.queryByTestId(`review-task-${PAGE_TWO}`)).toBeNull());
        expect((await taskOf(PAGE_TWO)).noted_until).toBe('2027-03-17');

        await press(button('Show Noted'));
        await press(button('Un-note Page two'));
        await waitFor(async () => expect((await taskOf(PAGE_TWO)).noted_until).toBeNull());
    });

    it('opens on every task of the series it was opened for, and one of them', async () => {
        await open(dana, <TaskReview />, { params: { seriesId: WRITING } });
        expect(screen.queryByTestId(`review-task-${REPORT}`)).toBeNull();
        await press(button('Open Essay'));
        expect(stood.push).toHaveBeenCalledWith({ pathname: '/sync/task-series/task', params: { taskId: ESSAY, seriesId: WRITING, date: TODAY, review: '1' } });
    });
});

describe('the editor', () => {
    it('writes a new series, a task on each Return, and saves nothing until there is something', async () => {
        await open(dana, <TaskSeriesEditor />, { params: { seriesId: 'new' } });
        await leaveApp();
        expect(await device.rows('SELECT id FROM task_series')).toHaveLength(2);

        await write('Name of the series', 'Science');
        await press(button('Eli'));
        await press(button('Study'));
        await write('Title of task 1', 'Volcanoes');
        await act(async () => void fireEvent.keyDown(screen.getByLabelText('Title of task 1'), { key: 'Enter' }));
        await write('Title of task 2', 'Build one');
        await press(button('Indent: Build one'));
        await press(button('Add Day Break'));
        await write('Title of task 3', 'Rivers');
        expect(screen.getByText('3 tasks • 2 days')).toBeTruthy();
        await leaveApp();

        await waitFor(() => expect(screen.getByText('Saved')).toBeTruthy());
        const [series] = await device.rows(`SELECT * FROM task_series WHERE name = 'Science'`) as Array<Record<string, unknown>>;
        expect(series).toMatchObject({ family_member_id: ELI, chore_id: STUDY, start_date: TODAY, target_end_date: null });
        expect(await linesOf(series!.id as string)).toEqual([
            { title: 'Volcanoes', level: 0, broken: 0 },
            { title: 'Build one', level: 1, broken: 0 },
            { title: '', level: 0, broken: 1 },
            { title: 'Rivers', level: 0, broken: 0 },
        ]);
    });

    it('saves by itself, a moment after the last letter', async () => {
        await open(dana, <TaskSeriesEditor />, { params: { seriesId: WRITING } });
        await write('Title of task 1', 'Long essay');
        await waitFor(async () => expect(await linesOf(WRITING)).toEqual([{ title: 'Long essay', level: 0, broken: 0 }]), { timeout: 3000 });
    });

    it('shows what another device changed, and leaves it when something else is changed here', async () => {
        await open(dana, <TaskSeriesEditor />, { params: { seriesId: WRITING } });
        await device.receive('tasks', [{ id: uuid(60), task_series_id: WRITING, title: 'Poem', sort_order: 1, indentation_level: 0, is_day_break: 0, workflow_state: 'not_started', last_active_state: 'not_started', created_at }]);
        await waitFor(() => expect((screen.getByLabelText('Title of task 2') as HTMLInputElement).value).toBe('Poem'));
        await write('Name of the series', 'Creative writing');
        await leaveApp();
        await waitFor(async () => expect(await device.rows(`SELECT name FROM task_series WHERE id = '${WRITING}'`)).toEqual([{ name: 'Creative writing' }]));
        expect((await linesOf(WRITING)).map(({ title }: any) => title)).toEqual(['Essay', 'Poem']);
    });

    it('asks before deleting a task with something on it, and not for one without', async () => {
        await open(dana, <TaskSeriesEditor />, { params: { seriesId: READING } });
        await press(button('Delete: Report'));
        expect(Alert.alert.mock.calls[0]![1]).toContain('"Report" has 1 update');
        await answer('Cancel');
        await press(button('Delete: Page two'));
        expect(Alert.alert).toHaveBeenCalledTimes(1);
        await leaveApp();
        await waitFor(async () => expect((await linesOf(READING)).map(({ title }: any) => title)).toEqual(['Chapter one', 'Page one', '', 'Report']));
    });

    it('fills in a task’s details, which are saved on the task', async () => {
        stood.pick.mockResolvedValueOnce([{ name: 'rubric.pdf', type: 'application/pdf', kind: 'pdf' }]);
        await open(dana, <TaskSeriesEditor />, { params: { seriesId: WRITING } });
        await press(button('Details: Essay'));
        await waitFor(() => expect(screen.getByTestId(`task-details-${ESSAY}`)).toBeTruthy());

        await write('Notes for Essay', 'Two pages');
        await act(async () => void fireEvent.blur(screen.getByLabelText('Notes for Essay')));
        await write('Weight for Essay', '-2');
        await act(async () => void fireEvent.blur(screen.getByLabelText('Weight for Essay')));
        await press(button('Set a time for Essay'));
        await press(screen.getByRole('checkbox', { name: 'Allow early completion' }));
        await waitFor(async () => expect(await taskOf(ESSAY)).toMatchObject({ notes: 'Two pages', specific_time: '09:00', override_work_ahead: 1 }));
        // Less than nothing is no weight.
        expect((await taskOf(ESSAY)).weight).toBeNull();
        expect((screen.getByLabelText('Weight for Essay') as HTMLInputElement).value).toBe('0');

        await press(button('Upload a file for Essay'));
        await waitFor(() => expect(button('Open rubric.pdf')).toBeTruthy());
        await press(button('Open rubric.pdf'));
        expect(screen.getByTestId('preview').textContent).toBe('rubric.pdf');

        await press(button('Add a response field to Essay'));
        await press(button('Photo'));
        await write('Name of the field', 'Your draft');
        await press(screen.getByRole('checkbox', { name: 'Required' }));
        await press(button('Add this field'));
        await waitFor(() => expect(screen.getByText('Photo • Required')).toBeTruthy());
        await press(button('Remove the field Your draft'));
        await answer('Remove');
        await waitFor(() => expect(screen.queryByText('Your draft')).toBeNull());
    });

    it('says so when the series has gone', async () => {
        await open(dana, <TaskSeriesEditor />, { params: { seriesId: uuid(99) } });
        expect(screen.getByText('This series isn’t here')).toBeTruthy();
    });

    it('changes nothing while changes are paused', async () => {
        await open(dana, <TaskSeriesEditor />, { params: { seriesId: WRITING }, frozen: true });
        expect(screen.getByText('Changes are paused on the family server.')).toBeTruthy();
        expect(button('Add Task').getAttribute('aria-disabled')).toBe('true');
        expect(button('Delete: Essay').getAttribute('aria-disabled')).toBe('true');
    });
});
