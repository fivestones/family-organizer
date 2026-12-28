// @vitest-environment jsdom

import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Principal } from '@family-organizer/data';
import type { TestDevice } from '@/test/utils/device';
import { openScreenDevice } from '@/test/utils/screen-device';
import { Phone, phoneSession } from '@/test/utils/phone-session';
import { Alert, AppState, Clipboard, screen as glass, scrollTo } from '@/test/utils/react-native';
import { Messages } from '../../../mobile/src/powersync/messages/Messages';
import { OutboxProvider } from '../../../mobile/src/powersync/messages/outbox';
import { About } from '../../../mobile/src/powersync/things/About';

// The phone's Messages tab, over a real local database. What only the server does is answered for by a stand-in that
// writes down what it was asked. React Native is stood in for, so this is what the screen says and does, not how it looks.

const { router, params, files, network, folders, front, sound, mic } = vi.hoisted(() => ({
    router: { setParams: vi.fn(), push: vi.fn(), replace: vi.fn(), dismissTo: vi.fn(), back: vi.fn() },
    params: { current: {} as Record<string, unknown> },
    files: { pick: vi.fn(), send: vi.fn() },
    network: { isOnline: true, isOffline: false },
    /** Where the phone keeps files, by their addresses. */
    folders: new Set<string>(),
    /** Whether the tab is the one being looked at. */
    front: { is: true, listeners: new Set<() => void>() },
    /** The microphone: whether it may be used, and what is asked of it. */
    mic: { granted: true, record: vi.fn(), stop: vi.fn(async () => undefined) },
    sound: { play: vi.fn(), pause: vi.fn(), status: { playing: false, currentTime: 0, duration: 0, isLoaded: false, didJustFinish: false } },
}));
vi.mock('react-native', () => import('@/test/utils/react-native'));
vi.mock('react-native-safe-area-context', async () => ({ SafeAreaView: (await import('@/test/utils/react-native')).View, useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }) }));
vi.mock('react-native-gesture-handler', () => import('@/test/utils/phone-gestures'));
vi.mock('react-native-reanimated', async () => {
    const { View } = await import('@/test/utils/react-native');
    const { useRef } = await import('react');
    const same = (value: unknown) => value;
    return { default: { View }, useSharedValue: (value: unknown) => useRef({ value }).current, useAnimatedStyle: (style: () => unknown) => style(), withTiming: same, FadeIn: { duration: same }, FadeOut: { duration: same }, ZoomIn: { duration: same } };
});
vi.mock('react-native-webview', () => ({ WebView: () => null }));
vi.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, getNumber: () => undefined, getBoolean: () => undefined, set: () => undefined }) }));
vi.mock('expo-haptics', () => ({ impactAsync: async () => undefined, ImpactFeedbackStyle: {} }));
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }));
vi.mock('expo-image', () => ({ Image: ({ source, accessibilityLabel }: any) => <img alt={accessibilityLabel ?? ''} src={source?.uri} /> }));
vi.mock('expo-audio', async () => {
    const { useMemo } = await import('react');
    return {
        setAudioModeAsync: async () => undefined,
        useAudioPlayer: (source: { uri: string } | null) => useMemo(() => ({ play: () => sound.play(source?.uri), pause: sound.pause, seekTo: async () => undefined }), [source]),
        useAudioPlayerStatus: () => sound.status,
        RecordingPresets: { HIGH_QUALITY: {} },
        getRecordingPermissionsAsync: async () => ({ granted: mic.granted }),
        requestRecordingPermissionsAsync: async () => ({ granted: mic.granted }),
        useAudioRecorderState: () => ({ isRecording: false, durationMillis: 0 }),
        useAudioRecorder: () => useMemo(() => ({ uri: 'file:///voice.m4a', prepareToRecordAsync: async () => undefined, record: mic.record, stop: mic.stop, getStatus: () => ({ metering: -6 }) }), []),
    };
});
vi.mock('../../../mobile/src/hooks/usePhotoUri', () => ({ usePhotoUri: (key: string | null) => key && `https://files.test/${key}` }));
vi.mock('../../../mobile/src/hooks/usePresignedUrl', () => ({ usePresignedUrl: (key: string | null) => key && `https://files.test/${key}` }));
vi.mock('expo-router', async () => {
    const { useEffect, useState } = await import('react');
    return {
        router,
        useLocalSearchParams: () => params.current,
        // Over the Messages tab.
        useNavigation: () => ({ getState: () => ({ index: 1, routes: [{ name: '(tabs)', state: { index: 0, routes: [{ name: 'messages' }] } }, { name: 'about' }] }) }),
        useFocusEffect: (effect: () => (() => void) | undefined) => {
            const [, again] = useState(0);
            useEffect(() => {
                const hear = () => again((count) => count + 1);
                front.listeners.add(hear);
                return () => void front.listeners.delete(hear);
            }, []);
            const isInFront = front.is;
            useEffect(() => (isInFront ? effect() : undefined), [effect, isInFront]);
        },
    };
});
vi.mock('@expo/vector-icons/Ionicons', () => ({ default: () => null }));
vi.mock('../../../mobile/src/powersync/messages/MessageNotices', () => ({ askToNotify: vi.fn() }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: async (key: string) => localStorage.getItem(key),
        setItem: async (key: string, value: string) => localStorage.setItem(key, value),
        removeItem: async (key: string) => localStorage.removeItem(key),
        getAllKeys: async () => Object.keys(localStorage),
        multiGet: async (keys: string[]) => keys.map((key) => [key, localStorage.getItem(key)]),
    },
}));
vi.mock('expo-file-system', () => {
    const address = (parts: Array<string | { uri: string }>) => parts.map((part) => (typeof part === 'string' ? part : part.uri)).join('/');
    class Kept {
        uri: string;
        constructor(...parts: Array<string | { uri: string }>) {
            this.uri = address(parts);
        }
        get exists() {
            return folders.has(this.uri);
        }
        create() {
            folders.add(this.uri);
        }
        copy(to: Kept) {
            folders.add(to.uri);
        }
        delete() {
            for (const each of Array.from(folders)) if (each.startsWith(this.uri)) folders.delete(each);
        }
    }
    return { File: Kept, Directory: Kept, Paths: { document: { uri: 'file:///documents' } } };
});
vi.mock('../../../mobile/src/lib/attachments', () => ({
    pickAttachmentDocuments: files.pick, pickLibraryMedia: files.pick, captureCameraImage: files.pick, captureCameraVideo: files.pick, uploadPendingAttachments: files.send,
    createRecordedAudioAttachment: ({ uri, name, durationMillis }: any) => ({ uri, name, type: 'audio/mp4', kind: 'audio', durationSec: durationMillis / 1000 }),
}));
vi.mock('../../../mobile/src/components/AttachmentPreviewModal', () => ({ AttachmentPreviewModal: ({ attachment }: any) => (attachment ? <div role="dialog">Showing {attachment.name}</div> : null) }));
vi.mock('../../../mobile/src/components/AvatarPhotoImage', () => ({ AvatarPhotoImage: ({ fallback }: any) => fallback }));
vi.mock('../../../mobile/src/powersync/calendar/ModalSheet', () => ({ ModalSheet: ({ testID, header, children }: any) => <div data-testid={testID}>{header}{children}</div> }));
vi.mock('../../../mobile/src/providers/NetworkStatusProvider', () => ({ useNetworkStatus: () => network }));
vi.mock('../../../mobile/src/providers/DeviceSessionProvider', () => ({ useDeviceSession: () => ({ clearDeviceSession: vi.fn() }) }));
vi.mock('../../../mobile/src/lib/server-url', () => ({ getServerUrl: () => 'https://family.test' }));
vi.mock('../../../mobile/src/theme/ThemeProvider', async () => {
    const { getThemeColors } = await import('../../../mobile/src/theme/tokens');
    const colors = getThemeColors('classic');
    return { useAppTheme: () => ({ colors, themeName: 'classic' }) };
});

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [DANA, ELI, FAY] = [uuid(1), uuid(2), uuid(3)];
const [FAMILY, PARENTS, DIRECT, KIDS, NEW] = [11, 12, 13, 14, 15].map(uuid);
const [HELLO, ANSWER, RULES, SECRET] = [21, 22, 23, 24].map(uuid);
const NOW = '2027-03-10T12:00:00.000Z';
const at = (time: string) => `2027-03-10T${time}:00.000Z`;

const dana = { type: 'parent', familyMemberId: DANA } as const;
const eli = { type: 'kid', familyMemberId: ELI } as const;
const nobody = { type: 'kid', familyMemberId: null } as const;

let device: TestDevice;
/** What the server was asked to change, oldest first. */
let asked: Array<[path: string, body: any]>;
/** How it answers, by the end of the path. Anything else goes well. */
let answers: Record<string, () => { status: number; body?: unknown }>;
const requests = (end: string) => asked.filter(([path]) => path.endsWith(end)).map(([, body]) => body);

const message = (id: string, thread_id: string, author_id: string, body: string, time: string, more = {}) => ({ id, thread_id, author_id, body, importance: 'normal', is_system: 0, created_at: at(time), editable_until: null, ...more });

async function open(principal: Principal, wanted: Record<string, unknown> = {}, prepare?: () => Promise<void>, { frozen = false, Page = Messages }: { frozen?: boolean; Page?: React.ComponentType } = {}) {
    params.current = wanted;
    device = await openScreenDevice(principal, {
        now: NOW,
        server: (path, { body }) => {
            const known = Object.entries(answers).find(([end]) => path.endsWith(end));
            if (path.endsWith('/server-time')) return { status: 200, body: { serverNow: NOW } };
            if (path.endsWith('/presence') && !known) return { status: 200, body: { peers: [] } };
            if (!path.endsWith('/presence')) asked.push([path, body]);
            return known ? known[1]() : { status: 200, body: {} };
        },
    });
    await device.receive('family_members', [[DANA, 'Dana', 'parent'], [ELI, 'Eli', 'child'], [FAY, 'Fay', 'child']].map(([id, name, role], index) => ({ id, name, role, sort_order: index })));
    const thread = (id: string, thread_type: string, title: string | null, time: string | null, preview: string | null, people: string[], more = {}) => ({ row: { id, thread_type, title, latest_message_at: time && at(time), latest_message_preview: preview, created_at: at('01:00') }, people, more });
    // A child's device is sent only the threads they are in.
    const threads = [
        thread(FAMILY, 'family', 'Family', '09:30', 'See you there', [DANA, ELI, FAY]),
        thread(PARENTS, 'parents_only', 'Parents', null, null, [DANA]),
        thread(DIRECT, 'direct', 'Dana & Eli', '08:00', 'Shoes by the door', [DANA, ELI], { last_read_at: at('08:30') }),
        thread(KIDS, 'group', 'Den', '07:00', 'Bring the rope', [ELI, FAY]),
    ].filter(({ people }) => principal.type === 'parent' || people.includes(principal.familyMemberId!));
    await device.receive('message_threads', threads.map(({ row }) => row));
    await device.receive('message_thread_members', threads.flatMap(({ row, people, more }) => people.map((person) => ({ id: `${row.id}.${person}`, thread_id: row.id, family_member_id: person, member_role: 'member', notification_level: 'all', is_archived: 0, joined_at: at('01:00'), ...more }))));
    await device.receive('messages', [
        message(HELLO, FAMILY, DANA, 'Dinner at six?', '09:00', { importance: 'urgent' }),
        message(ANSWER, FAMILY, ELI, 'See you there', '09:30', { reply_to_id: HELLO, editable_until: '2027-03-10T12:10:00.000Z' }),
        message(SECRET, KIDS, FAY, 'Bring the rope', '07:00'),
    ].filter(({ thread_id }) => threads.some(({ row }) => row.id === thread_id)));
    await prepare?.();
    const manager = phoneSession(device, principal);
    render(<Phone manager={manager} frozen={frozen}><OutboxProvider><Page /></OutboxProvider></Phone>);
    await screen.findAllByText(/./);
    await waitFor(() => expect(screen.queryByText(/^(Loading|Opening)/)).toBeNull());
    return manager;
}
const press = (element: HTMLElement) => act(async () => void fireEvent.click(element));
/** Held, a message or a conversation shows what can be done with it. */
const hold = (element: HTMLElement) => act(async () => void fireEvent.contextMenu(element));
const button = (name: string | RegExp, inside: { getByRole: typeof screen.getByRole } = screen) => inside.getByRole('button', { name });
const write = (label: string, value: string) => act(async () => void fireEvent.change(screen.getByLabelText(label), { target: { value } }));
const openThread = async (id: string) => {
    await press(await screen.findByTestId(`thread-${id}`));
    const messages = within(await screen.findByTestId('messages'));
    await waitFor(() => expect([...messages.queryAllByTestId(/^message-0/), ...messages.queryAllByText(/^No messages yet/)]).not.toEqual([]));
    return messages;
};
const bubble = (id: string) => within(screen.getByTestId(`message-${id}`));
const menuOf = async (id: string) => {
    await hold(screen.getByTestId(`bubble-${id}`));
    return within(screen.getByTestId('message-menu'));
};
/** What a message's menu offers, less the way out of it. */
const offered = async (id: string) => {
    const names = (await menuOf(id)).getAllByRole('button').map((each) => each.getAttribute('aria-label') ?? each.textContent);
    await press(button('Close'));
    return names.filter((name) => name !== 'Close' && name !== 'More reactions' && !name!.startsWith('React with'));
};
const inThreadMenu = async (name: string) => {
    await press(button('More about this conversation'));
    await press(button(name));
};
const listed = () => screen.queryAllByTestId(/^thread-0/).map((row) => row.getAttribute('data-testid')!.slice('thread-'.length));
const answerAlert = (label: string) => act(async () => Alert.alert.mock.calls.at(-1)![2].find(({ text }: { text: string }) => text === label).onPress());

beforeEach(() => {
    asked = [];
    answers = {};
    vi.clearAllMocks();
    files.send.mockImplementation(async (picked: Array<{ name: string }>) => picked.map(({ name }) => ({ id: uuid(90), name, url: `files/${name}`, type: 'image/png' })));
    Object.assign(network, { isOnline: true, isOffline: false });
    mic.granted = true;
    front.is = true;
    Object.assign(glass, { width: 393, height: 852 });
    Object.assign(sound.status, { playing: false, currentTime: 0, duration: 0, isLoaded: false });
    localStorage.clear();
});
afterEach(async () => {
    cleanup();
    await device?.close();
});

describe('the list of conversations', () => {
    it('opens on the list, newest first, and says how much of each is new', async () => {
        await open(eli);
        expect(listed()).toEqual([FAMILY, DIRECT, KIDS]);
        expect(button('Family, 1 unread. See you there')).toBeInTheDocument();
        // Two people’s conversation goes by whoever is not reading it. Eli has seen what is in it.
        expect(button('Dana. Shoes by the door')).toBeInTheDocument();
    });

    it('puts pinned ones first, and those put away where they can be found again', async () => {
        await open(eli, {}, async () => {
            const place = (thread: string, more: object) => ({ id: `${thread}.${ELI}`, thread_id: thread, family_member_id: ELI, member_role: 'member', joined_at: at('01:00'), is_archived: 0, last_read_at: at('10:00'), ...more });
            await device.receive('message_thread_members', [place(KIDS, { pinned_at: at('10:00') }), place(DIRECT, { is_archived: 1 })]);
        });
        expect(listed()).toEqual([KIDS, FAMILY]);
        await write('Search the conversations', 'rope');
        expect(listed()).toEqual([KIDS]);
        // Someone searching finds it wherever it was put.
        await write('Search the conversations', 'shoes');
        expect(listed()).toEqual([DIRECT]);
        await write('Search the conversations', 'nothing like it');
        expect(screen.getByText('Nothing found for “nothing like it”.')).toBeInTheDocument();
        await write('Search the conversations', '');
        await press(button('More'));
        await press(button('Archived conversations'));
        expect(listed()).toEqual([DIRECT]);
        await hold(screen.getByTestId(`thread-${DIRECT}`));
        await press(button('Unarchive'));
        expect(requests('/preferences')).toEqual([{ threadId: DIRECT, isArchived: false }]);
        await press(button('Back to all messages'));
        expect(listed()).toEqual([KIDS, FAMILY]);
    });

    it('goes back to the list from a conversation', async () => {
        await open(eli);
        await openThread(FAMILY);
        expect(listed()).toEqual([]);
        await press(button('Back to all messages'));
        expect(listed()).toEqual([FAMILY, DIRECT, KIDS]);
    });

    it('stands beside the conversation where there is room for both', async () => {
        glass.width = 1024;
        await open(eli);
        expect(screen.getByText('Choose a conversation, or start a new one.')).toBeInTheDocument();
        await openThread(FAMILY);
        expect(listed()).toEqual([FAMILY, DIRECT, KIDS]);
        expect(screen.getByTestId(`thread-${FAMILY}`)).toHaveAttribute('aria-selected', 'true');
        expect(screen.queryByRole('button', { name: 'Back to all messages' })).toBeNull();
    });

    it('opens on the conversation another tab asked for, once', async () => {
        await open(eli, { threadId: DIRECT });
        expect(await screen.findByText('No messages yet. Say hello.')).toBeInTheDocument();
        expect(router.setParams).toHaveBeenCalledWith(expect.objectContaining({ threadId: undefined }));
    });

    it('asks for the family’s own threads when they are not there yet', async () => {
        await open(eli);
        expect(requests('/bootstrap')).toEqual([]);
        cleanup();
        await device.close();
        await open(eli, {}, async () => void (await device.device.db.execute(`DELETE FROM message_threads WHERE id = ?`, [FAMILY])));
        await waitFor(() => expect(requests('/bootstrap')).toHaveLength(1));
    });

    it('asks whoever it is to log in when nobody is', async () => {
        await open(nobody);
        expect(screen.getByText('Log in to see your messages.')).toBeInTheDocument();
        await press(button('Log in'));
        expect(within(screen.getByRole('dialog')).getByText('Choose your name to log in.')).toBeInTheDocument();
        expect(asked).toEqual([]);
    });
});

describe('a new message', () => {
    const choose = (name: string) => press(screen.getByRole('checkbox', { name }));

    it('to one person is a conversation with them, and opens as it arrives', async () => {
        answers['/threads'] = () => ({ status: 200, body: { threadId: NEW } });
        await open(eli);
        await press(button('New message'));
        expect(button('Choose who it’s to')).toHaveAttribute('aria-disabled', 'true');
        expect(screen.queryByRole('checkbox', { name: 'Eli' })).toBeNull();
        await choose('Fay');
        expect(screen.queryByLabelText('Group name (optional)')).toBeNull();
        await press(button('Message Fay'));
        expect(requests('/threads')).toEqual([{ threadType: 'direct', participantIds: [FAY] }]);
        expect(await screen.findByText('Opening the conversation…')).toBeInTheDocument();
        await device.receive('message_threads', [{ id: NEW, thread_type: 'direct', title: 'Eli & Fay', created_at: NOW }]);
        await device.receive('message_thread_members', [ELI, FAY].map((person) => ({ id: `${NEW}.${person}`, thread_id: NEW, family_member_id: person, member_role: 'member', is_archived: 0, joined_at: NOW })));
        expect(await screen.findByLabelText('Message')).toBeInTheDocument();
        expect(button('Fay. See who is in it')).toBeInTheDocument();
    });

    it('to several is a group, which may have a name, and says when it could not be started', async () => {
        answers['/threads'] = () => ({ status: 503, body: { error: 'Changes are paused.' } });
        await open(eli);
        await press(button('New message'));
        await choose('Dana');
        await choose('Fay');
        await write('Group name (optional)', ' Treehouse ');
        await press(button('Start a group of 3'));
        expect(requests('/threads')).toEqual([{ threadType: 'group', participantIds: [DANA, FAY], title: 'Treehouse' }]);
        expect(Alert.alert).toHaveBeenCalledWith('Unable to start the conversation', 'Changes are paused.');
        expect(screen.getByLabelText('Group name (optional)')).toHaveValue(' Treehouse ');
    });

    it('names a group nobody named by the others in it, once', async () => {
        await open(eli, {}, async () => {
            // The server calls it by everyone in it, in an order of its own.
            await device.receive('message_threads', [{ id: NEW, thread_type: 'group', title: 'Fay, Dana, Eli', created_at: NOW }]);
            await device.receive('message_thread_members', [DANA, ELI, FAY].map((person) => ({ id: `${NEW}.${person}`, thread_id: NEW, family_member_id: person, member_role: 'member', is_archived: 0, joined_at: NOW })));
        });
        await openThread(NEW);
        // Over the conversation, and where it begins.
        expect(button('Dana, Fay. See who is in it')).toHaveTextContent(/^DF|^FD/);
        expect(screen.getAllByText('Dana, Fay')).toHaveLength(2);
    });

    it('lets anyone in a group name it and add people, and says in it what was done', async () => {
        await open(eli, {}, () => device.receive('messages', [message(RULES, KIDS, FAY, 'named the group “Den”', '06:00', { is_system: 1 })]));
        await openThread(KIDS);
        expect(screen.getByText('Fay named the group “Den”')).toBeInTheDocument();
        await inThreadMenu('Name and people');
        await press(button('Rename the group'));
        expect(screen.getByLabelText('Group name')).toHaveValue('Den');
        await write('Group name', ' Treehouse ');
        await press(button('Save'));
        expect(requests('/title')).toEqual([{ title: 'Treehouse' }]);

        await press(button('Add people'));
        expect(button('Add')).toHaveAttribute('aria-disabled', 'true');
        // Only who is not in it yet.
        expect(screen.getAllByRole('checkbox').map((each) => each.getAttribute('aria-label'))).toEqual(['Dana']);
        await choose('Dana');
        answers['/members'] = () => ({ status: 503, body: { error: 'Changes are paused.' } });
        await press(button('Add Dana'));
        expect(requests('/members')).toEqual([{ participantIds: [DANA] }]);
        expect(Alert.alert).toHaveBeenCalledWith('Unable to add to the group', 'Changes are paused.');
        expect(button('Add Dana')).toBeInTheDocument();
    });

    it('changes nothing of a conversation that is not a group', async () => {
        await open(eli);
        await openThread(FAMILY);
        await press(button('Family. See who is in it'));
        expect(screen.queryByRole('button', { name: 'Add people' })).toBeNull();
        expect(screen.queryByRole('button', { name: /the group$/ })).toBeNull();
    });
});

describe('a conversation', () => {
    it('shows its messages oldest to newest, with what each answers, and marks it read', async () => {
        await open(eli);
        const messages = await openThread(FAMILY);
        expect(messages.getAllByTestId(/^message-0/).map((row) => row.getAttribute('data-testid'))).toEqual([`message-${HELLO}`, `message-${ANSWER}`]);
        expect(messages.getByText('Today')).toBeInTheDocument();
        expect(bubble(HELLO).getByText('Urgent')).toBeInTheDocument();
        expect(bubble(HELLO).getByText('Dana')).toBeInTheDocument();
        expect(bubble(ANSWER).getByText('Dinner at six?')).toBeInTheDocument();
        await waitFor(() => expect(requests('/read')).toEqual([{ threadId: FAMILY, lastReadMessageId: ANSWER }]));
    });

    it('has nothing around a message but the message, until it is held', async () => {
        await open(eli);
        await openThread(FAMILY);
        expect(bubble(HELLO).queryAllByRole('button')).toEqual([]);
        expect(await offered(HELLO)).toEqual(['Reply', 'Copy text', 'Info']);
        expect(await offered(ANSWER)).toEqual(['Reply', 'Copy text', 'Edit', 'This is about…', 'Info', 'Delete']);
    });

    it('is read only while it is being looked at', async () => {
        await open(eli);
        await openThread(FAMILY);
        await waitFor(() => expect(requests('/read')).toHaveLength(1));
        const look = (is: boolean) => act(async () => {
            front.is = is;
            front.listeners.forEach((hear) => hear());
        });
        await look(false);
        await device.receive('messages', [message(RULES, FAMILY, DANA, 'Bring a coat', '10:00')]);
        expect(await screen.findByText('Bring a coat')).toBeInTheDocument();
        expect(requests('/read')).toHaveLength(1);
        await look(true);
        await waitFor(() => expect(requests('/read').at(-1)).toEqual({ threadId: FAMILY, lastReadMessageId: RULES }));
    });

    it('reads further back as its top is reached, and searches', async () => {
        await open(eli, {}, () => device.receive('messages', Array.from({ length: 150 }, (_, index) => message(uuid(1000 + index), DIRECT, DANA, index === 0 ? 'The very first' : `Note ${index}`, `0${Math.floor(index / 60)}:${String(index % 60).padStart(2, '0')}`))));
        const messages = await openThread(DIRECT);
        await waitFor(() => expect(messages.getAllByTestId(/^message-0/)).toHaveLength(100));
        expect(screen.queryByText('The very first')).toBeNull();
        await press(button('Reach the end'));
        await waitFor(() => expect(screen.getAllByTestId(/^message-0/)).toHaveLength(150));
        await inThreadMenu('Search');
        await write('Search in this conversation', 'very first');
        expect(await screen.findByText('1 found')).toBeInTheDocument();
        expect(screen.getAllByTestId(/^message-0/)).toHaveLength(1);
        await press(button('Close the search'));
        await waitFor(() => expect(screen.getAllByTestId(/^message-0/)).toHaveLength(150));
    });

    it('says who else is there, who is writing, and who is in it', async () => {
        const [there, writing] = [DANA, FAY].map((familyMemberId, index) => ({ familyMemberId, name: ['Dana', 'Fay'][index], avatarUrl: '', composing: false }));
        answers['/presence'] = () => ({ status: 200, body: { peers: [there, writing] } });
        await open(eli);
        await openThread(FAMILY);
        expect(await screen.findByText('Here now: Dana, Fay')).toBeInTheDocument();
        there.composing = true;
        expect(await screen.findByText('Dana is typing…', undefined, { timeout: 3000 })).toBeInTheDocument();
        await press(button('Family. See who is in it'));
        expect(within(screen.getByRole('dialog')).getByText('3 people')).toBeInTheDocument();
        expect(within(screen.getByRole('dialog')).getAllByText('Here now')).toHaveLength(2);
    });

    it('is pinned, quieted and put away from its menu, which says when that could not be done', async () => {
        await open(eli);
        await openThread(FAMILY);
        await inThreadMenu('Pin to the top');
        await inThreadMenu('Mute notifications');
        expect(requests('/preferences')).toEqual([{ threadId: FAMILY, isPinned: true }, { threadId: FAMILY, notificationLevel: 'mute' }]);
        answers['/preferences'] = () => ({ status: 503, body: { error: 'Changes are paused.' } });
        await inThreadMenu('Archive');
        expect(Alert.alert).toHaveBeenCalledWith('Unable to archive the conversation', 'Changes are paused.');
        expect(screen.getByTestId('messages')).toBeInTheDocument();
        answers = {};
        await inThreadMenu('Archive');
        expect(listed()).toEqual([FAMILY, DIRECT, KIDS]);
    });
});

describe('a voice message', () => {
    const microphone = () => button('Record a voice message');
    const finger = (what: 'mouseDown' | 'mouseMove' | 'mouseUp', clientX = 0, clientY = 0) => act(async () => void fireEvent[what](microphone(), { clientX, clientY }));
    const wait = (time: number) => act(() => new Promise((resolve) => setTimeout(resolve, time)));

    it('is recorded while the microphone is held, and goes as it is let go', async () => {
        await open(eli);
        await openThread(FAMILY);
        await finger('mouseDown');
        expect(mic.record).toHaveBeenCalledOnce();
        expect(screen.getByText('Slide to cancel')).toBeInTheDocument();
        await wait(800);
        await finger('mouseUp');
        await waitFor(() => expect(requests('/messages')).toHaveLength(1));
        expect(requests('/messages')[0]).toMatchObject({ threadId: FAMILY, body: '' });
        const [[sent]] = files.send.mock.calls.at(-1)!;
        expect(sent).toMatchObject({ uri: expect.stringMatching(/^file:/), name: 'Voice message.m4a', kind: 'audio' });
        expect(sent.durationSec).toBeGreaterThan(0.7);
        expect(sent.waveformPeaks).toHaveLength(48);
        expect(screen.queryByTestId('voice-bar')).toBeNull();
    });

    it('is nothing when the microphone was only pressed, which says how it is used', async () => {
        await open(eli);
        await openThread(FAMILY);
        await finger('mouseDown');
        await finger('mouseUp');
        expect(await screen.findByText('Hold to record, and let go to send.')).toBeInTheDocument();
        expect(files.send).not.toHaveBeenCalled();
    });

    it('is thrown away by sliding left, and goes on by itself by sliding up', async () => {
        await open(eli);
        await openThread(FAMILY);
        await finger('mouseDown', 300, 800);
        await finger('mouseMove', 200, 800);
        expect(screen.queryByTestId('voice-bar')).toBeNull();
        await finger('mouseUp', 200, 800);

        await finger('mouseDown', 300, 800);
        await finger('mouseMove', 300, 720);
        expect(screen.queryByText('Slide to cancel')).toBeNull();
        await press(button('Cancel the recording'));
        expect(files.send).not.toHaveBeenCalled();

        await finger('mouseDown', 300, 800);
        await finger('mouseMove', 300, 720);
        await wait(800);
        await press(button('Send voice message'));
        await waitFor(() => expect(files.send).toHaveBeenCalledOnce());
    });

    it('waits in the field when the app was left while it was recorded', async () => {
        await open(eli);
        await openThread(FAMILY);
        await finger('mouseDown');
        await wait(800);
        await act(async () => AppState.change('background'));
        expect(await screen.findByLabelText('Leave out Voice message.m4a')).toBeInTheDocument();
        expect(files.send).not.toHaveBeenCalled();
    });

    it('says when the phone does not allow the microphone, which is not there beside something to send', async () => {
        mic.granted = false;
        await open(eli);
        await openThread(FAMILY);
        await finger('mouseDown');
        expect(Alert.alert).toHaveBeenCalledWith('The microphone is off', expect.any(String));
        expect(mic.record).not.toHaveBeenCalled();
        await write('Message', 'Hi');
        expect(screen.queryByRole('button', { name: 'Record a voice message' })).toBeNull();
        expect(button('Send message')).toBeInTheDocument();
    });
});

describe('what can be done with a message', () => {
    it('is given a reaction, which says whose it is', async () => {
        await open(eli, {}, () => device.receive('message_reactions', [{ id: `${HELLO}.${ELI}.👍`, message_id: HELLO, family_member_id: ELI, emoji: '👍', created_at: NOW }]));
        await openThread(FAMILY);
        await press(button('React with ❤️', await menuOf(HELLO)));
        expect(requests('/reactions')).toEqual([{ emoji: '❤️' }]);
        expect(screen.queryByTestId('message-menu')).toBeNull();
        await press(button('Reactions: 👍 You', bubble(HELLO)));
        await press(button('Remove 👍'));
        expect(requests('/reactions')).toEqual([{ emoji: '❤️' }, { emoji: '👍' }]);
    });

    it('has more reactions behind the usual ones', async () => {
        await open(eli);
        await openThread(FAMILY);
        const menu = await menuOf(HELLO);
        expect(menu.queryByRole('button', { name: 'React with 🎉' })).toBeNull();
        await press(button('More reactions', menu));
        expect(button('React with ❤️', menu)).toBeInTheDocument();
        await press(button('React with 🎉', menu));
        expect(requests('/reactions')).toEqual([{ emoji: '🎉' }]);
    });

    it('is answered from its menu or by pulling it to the right, and goes to what another answers', async () => {
        await open(eli);
        await openThread(FAMILY);
        await press(button('Reply', await menuOf(HELLO)));
        const composer = within(screen.getByTestId('message-composer'));
        expect(composer.getByText('Dinner at six?')).toBeInTheDocument();
        await press(button('Stop replying'));
        expect(composer.queryByText('Dinner at six?')).toBeNull();

        const pull = (to: number) => act(async () => {
            const row = screen.getByTestId(`message-${HELLO}`);
            fireEvent.mouseDown(row, { clientX: 20 });
            fireEvent.mouseMove(row, { clientX: to });
            fireEvent.mouseUp(row, { clientX: to });
        });
        await pull(50);
        expect(composer.queryByText('Dinner at six?')).toBeNull();
        await pull(100);
        expect(composer.getByText('Dinner at six?')).toBeInTheDocument();
        await write('Message', 'Yes');
        await press(button('Send message'));
        expect(requests('/messages')).toEqual([expect.objectContaining({ threadId: FAMILY, body: 'Yes', replyToMessageId: HELLO, importance: 'normal', attachments: [] })]);
        expect(composer.queryByText('Dinner at six?')).toBeNull();

        await press(button('Go to what Dana said', bubble(ANSWER)));
        expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ viewPosition: 0.5 }));
    });

    it('is copied', async () => {
        await open(eli);
        await openThread(FAMILY);
        await press(button('Copy text', await menuOf(HELLO)));
        expect(Clipboard.setString).toHaveBeenCalledWith('Dinner at six?');
    });

    it('is changed or taken back by its writer while there is time', async () => {
        await open(eli);
        await openThread(FAMILY);
        await write('Message', 'Half a thought');
        await press(button('Edit', await menuOf(ANSWER)));
        expect(screen.getByLabelText('Message')).toHaveValue('See you there');
        await write('Message', 'See you at');
        // What was being written waits.
        await press(button('Cancel'));
        expect(screen.getByLabelText('Message')).toHaveValue('Half a thought');
        await press(button('Edit', await menuOf(ANSWER)));
        await write('Message', 'See you at seven');
        await press(button('Save changes'));
        expect(requests('/edit')).toEqual([{ body: 'See you at seven' }]);
        expect(screen.getByLabelText('Message')).toHaveValue('Half a thought');

        await press(button('Delete', await menuOf(ANSWER)));
        expect(requests('/remove')).toEqual([]);
        await answerAlert('Delete');
        expect(requests('/remove')).toHaveLength(1);
        await device.receive('messages', [message(ANSWER, FAMILY, ELI, '', '09:30', { deleted_at: NOW, removed_by: ELI, removed_reason: 'Deleted by author' })]);
        expect(await screen.findByText('You deleted this message.')).toBeInTheDocument();
        expect(await offered(ANSWER)).toEqual(['Info']);
    });

    it('is no longer theirs to change once the time is up', async () => {
        await open(eli, {}, () => device.receive('messages', [message(ANSWER, FAMILY, ELI, 'See you there', '09:30', { editable_until: at('11:59') })]));
        await openThread(FAMILY);
        await waitFor(async () => expect(await offered(ANSWER)).toEqual(['Reply', 'Copy text', 'This is about…', 'Info']));
    });

    it('asks for an acknowledgment until it is given, and says who gave one', async () => {
        const rules = message(RULES, FAMILY, DANA, 'Bikes stay out of the road', '10:00', { importance: 'needs_ack' });
        const from = (person: string) => ({ id: `${RULES}.${person}.acknowledged`, message_id: RULES, family_member_id: person, kind: 'acknowledged', created_at: person === FAY ? at('10:01') : at('10:02') });
        await open(eli, {}, async () => {
            await device.receive('messages', [rules]);
            await device.receive('message_acknowledgements', [from(FAY)]);
        });
        await openThread(FAMILY);
        expect(bubble(RULES).getByText('Please acknowledge')).toBeInTheDocument();
        await press(bubble(RULES).getByText('1 of 2 acknowledged'));
        const details = within(screen.getByRole('dialog'));
        expect(details.getByText('Acknowledged')).toBeInTheDocument();
        expect(details.getByText('Not acknowledged yet')).toBeInTheDocument();
        await press(button('Done'));
        await press(button('Acknowledge', bubble(RULES)));
        expect(requests('/acknowledge')).toEqual([{ messageId: RULES, kind: 'acknowledged' }]);
        await device.receive('message_acknowledgements', [from(ELI)]);
        expect(await screen.findByText('You acknowledged · 2 of 2 acknowledged')).toBeInTheDocument();
        expect(bubble(RULES).queryByRole('button', { name: 'Acknowledge' })).toBeNull();
    });
});

describe('what came with a message', () => {
    const file = (n: number, name: string, type: string, more = {}) => ({ id: uuid(n), message_id: HELLO, name, type, kind: type.split('/')[0], url: `files/${name}`, created_at: NOW, ...more });

    it('is a photo to see where it is, and to open over the screen', async () => {
        await open(eli, {}, () => device.receive('message_attachments', [file(80, 'menu.png', 'image/png', { width: 1200, height: 900 })]));
        await openThread(FAMILY);
        expect(within(button('Open menu.png')).getByRole('presentation')).toHaveAttribute('src', 'https://files.test/files/menu.png');
        await press(button('Open menu.png'));
        expect(within(screen.getByRole('dialog')).getByAltText('menu.png')).toBeInTheDocument();
        await press(button('Close the photo'));
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('is a recording to play where it is, fetched once it is asked for', async () => {
        await open(eli, {}, () => device.receive('message_attachments', [file(81, 'song.m4a', 'audio/m4a', { duration_sec: 65 })]));
        await openThread(FAMILY);
        expect(bubble(HELLO).getByText('1:05')).toBeInTheDocument();
        expect(sound.play).not.toHaveBeenCalled();
        await press(button('Play song.m4a'));
        await waitFor(() => expect(sound.play).toHaveBeenCalledWith('https://files.test/files/song.m4a'));
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('is any other file to open', async () => {
        await open(eli, {}, () => device.receive('message_attachments', [file(82, 'list.pdf', 'application/pdf', { kind: 'pdf', size_bytes: 2048 })]));
        await openThread(FAMILY);
        expect(bubble(HELLO).getByText('2 KB')).toBeInTheDocument();
        await press(button('Open list.pdf'));
        expect(screen.getByRole('dialog')).toHaveTextContent('Showing list.pdf');
    });
});

describe('writing a message', () => {
    const rope = { uri: 'file:///rope.png', name: 'rope.png', type: 'image/png', kind: 'image' };

    it('sends it with its files, and starts afresh', async () => {
        files.pick.mockResolvedValue([rope]);
        await open(eli);
        await openThread(FAMILY);
        // With nothing to send, the microphone is there.
        expect(screen.queryByRole('button', { name: 'Send message' })).toBeNull();
        // How much a message matters is a parent's to say.
        expect(screen.queryByRole('button', { name: 'Ask for an acknowledgment, or mark as urgent' })).toBeNull();
        await press(button('Add something'));
        await press(button('Photos'));
        await write('Message', 'Found it');
        await press(button('Send message'));
        await waitFor(() => expect(requests('/messages')).toEqual([expect.objectContaining({ body: 'Found it', attachments: [expect.objectContaining({ name: 'rope.png' })] })]));
        expect(screen.getByLabelText('Message')).toHaveValue('');
        expect(screen.queryByRole('button', { name: 'Leave out rope.png' })).toBeNull();
        // It is in the conversation already, from this phone, and is there once when it arrives.
        const [{ clientNonce }] = requests('/messages');
        expect(screen.getAllByText('Found it')).toHaveLength(1);
        await device.receive('messages', [message(RULES, FAMILY, ELI, 'Found it', '11:59', { client_nonce: clientNonce })]);
        await screen.findByTestId(`message-${RULES}`);
        expect(screen.getAllByText('Found it')).toHaveLength(1);
    });

    it('keeps one written with no connection, even while the app is closed, and sends it by itself as the same message', async () => {
        files.pick.mockResolvedValue([rope]);
        const waits = 'Not sent yet. It sends when you’re back online.';
        const lose = () => { throw new Error('The line went dead.'); };
        answers['/messages/messages'] = lose;
        await open(eli);
        await openThread(FAMILY);
        await press(button('Add something'));
        await press(button('File'));
        await write('Message', 'On my way');
        await press(button('Send message'));
        expect(await screen.findByText(waits)).toBeInTheDocument();
        // There is nothing for its writer to do.
        expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
        expect(Alert.alert).not.toHaveBeenCalled();
        const [first] = requests('/messages');

        cleanup();
        await device.close();
        await open(eli);
        await openThread(FAMILY);
        expect(await screen.findByText(waits)).toBeInTheDocument();
        await waitFor(() => expect(requests('/messages')).toHaveLength(2));
        // The photo is sent from the phone's own copy: where it was picked from has been emptied.
        expect(files.send.mock.calls.at(-1)![0]).toEqual([expect.objectContaining({ name: 'rope.png', uri: expect.stringMatching(/^file:\/\/\/documents\/unsent-messages\/.*\.png$/) })]);
        answers = {};
        await act(async () => AppState.change('active'));
        await waitFor(() => expect(requests('/messages')).toHaveLength(3));
        const third = requests('/messages')[2];
        expect(third).toEqual({ ...first, attachments: third.attachments });
        await waitFor(() => expect(localStorage).toHaveLength(0));
        expect(folders.size).toBe(0);
        expect(screen.queryByText(waits)).toBeNull();
        // The same words said again later are another message.
        await write('Message', 'On my way');
        await press(button('Send message'));
        expect(requests('/messages')[3].clientNonce).not.toBe(first.clientNonce);
    });

    it('says why the server would not take one, to be tried again or deleted', async () => {
        answers['/messages/messages'] = () => ({ status: 403, body: { error: 'You are not in it.' } });
        await open(eli);
        await openThread(FAMILY);
        await write('Message', 'Hello?');
        await press(button('Send message'));
        expect(await screen.findByText('Not sent')).toBeInTheDocument();
        expect(Alert.alert).toHaveBeenCalledWith('Message not sent', expect.stringContaining('You are not in it.'));
        await press(button('Try again'));
        await waitFor(() => expect(requests('/messages')).toHaveLength(2));
        await press(await screen.findByRole('button', { name: 'Delete' }));
        expect(screen.queryByText('Hello?')).toBeNull();
        await waitFor(() => expect(localStorage).toHaveLength(0));
    });

    it('keeps a half-written one for its writer, in its conversation', async () => {
        await open(eli);
        await openThread(FAMILY);
        await write('Message', 'I was going to say');
        await waitFor(() => expect(localStorage).toHaveLength(1), { timeout: 2000 });
        await press(button('Back to all messages'));
        await press(screen.getByTestId(`thread-${DIRECT}`));
        expect(await screen.findByLabelText('Message')).toHaveValue('');
        cleanup();
        await device.close();
        await open(eli);
        await openThread(FAMILY);
        await waitFor(() => expect(screen.getByLabelText('Message')).toHaveValue('I was going to say'));
        cleanup();
        await device.close();
        await open(dana);
        await openThread(FAMILY);
        expect(screen.getByLabelText('Message')).toHaveValue('');
    });

    it('lets a parent ask everyone to acknowledge it', async () => {
        await open(dana);
        await openThread(FAMILY);
        await press(button('Ask for an acknowledgment, or mark as urgent'));
        await press(button('Ask everyone to acknowledge'));
        // It says so over the field until it goes, and goes back to an ordinary message at a press.
        expect(button('Send it as a normal message')).toBeInTheDocument();
        await write('Message', 'Shoes off inside');
        await press(button('Send message'));
        expect(requests('/messages')).toEqual([expect.objectContaining({ importance: 'needs_ack' })]);
        expect(screen.queryByRole('button', { name: 'Send it as a normal message' })).toBeNull();
    });

    it('sends nothing while the server takes no changes', async () => {
        await open(eli, {}, undefined, { frozen: true });
        await openThread(FAMILY);
        await write('Message', 'Hello?');
        expect(button('Send message')).toHaveAttribute('aria-disabled', 'true');
        expect(await offered(ANSWER)).toEqual(['Reply', 'Copy text', 'Info']);
        await press(button('More about this conversation'));
        expect(button('Pin to the top')).toHaveAttribute('aria-disabled', 'true');
        expect(asked).toEqual([]);
    });
});

describe('a parent looking in', () => {
    it('sees conversations they are not in only when they ask to, reads them, and joins to write', async () => {
        await open(dana);
        expect(listed()).toEqual([FAMILY, DIRECT, PARENTS]);
        await press(button('More'));
        await press(button('Show conversations I’m not in'));
        expect(listed()).toEqual([FAMILY, DIRECT, PARENTS, KIDS]);
        await openThread(KIDS);
        expect(screen.getByText('You’re looking in on this conversation as a parent. Join it to write, and to hear of new messages.')).toBeInTheDocument();
        expect(screen.queryByLabelText('Message')).toBeNull();
        // Reading it leaves no trace in it, and the only thing to change is that a message is there.
        expect(requests('/read')).toEqual([]);
        expect(await offered(SECRET)).toEqual(['Copy text', 'Info', 'Delete']);
        await press(button('Join'));
        expect(requests('/watch')).toHaveLength(1);
        await device.receive('message_thread_members', [{ id: `${KIDS}.${DANA}`, thread_id: KIDS, family_member_id: DANA, member_role: 'watcher', is_archived: 0, joined_at: NOW }]);
        expect(await screen.findByLabelText('Message')).toBeInTheDocument();
        await inThreadMenu('Stop watching');
        await waitFor(() => expect(asked.at(-1)![0]).toMatch(/\/watch$/));
        expect(listed()).toContain(KIDS);
    });
});

describe('how someone hears of messages', () => {
    it('is theirs to set: quiet hours, and how often', async () => {
        await open(eli);
        await press(button('More'));
        await press(button('Notifications'));
        const saved = async () => (await device.rows(`SELECT message_quiet_hours_enabled AS quiet, message_quiet_hours_start AS start, message_digest_mode AS mode, message_digest_window_minutes AS every FROM family_members WHERE id = '${ELI}'`))[0];
        expect(screen.queryByText('Start')).toBeNull();
        await press(screen.getByLabelText('Quiet hours'));
        await press(await screen.findByRole('button', { name: 'Start: 10:00 PM' }));
        await press(button('9 o’clock'));
        expect(await screen.findByRole('button', { name: 'Start: 9:00 PM' })).toBeInTheDocument();
        await press(button('Digest'));
        await press(await screen.findByRole('button', { name: '60 minutes' }));
        await waitFor(async () => expect(await saved()).toEqual({ quiet: 1, start: '21:00', mode: 'digest', every: 60 }));
        await press(button('Done'));
        expect(screen.queryByText('Quiet hours')).toBeNull();
    });
});

describe('what a message is about', () => {
    const [READING, CHAPTER, ESSAY, ASKED, OTHER] = [51, 52, 53, 61, 62].map(uuid);
    const about = { about: `task:${CHAPTER}`, about_name: 'Chapter two', about_within: JSON.stringify([`series:${READING}`]) };
    const chapter = { address: `task:${CHAPTER}`, name: 'Chapter two', within: [`series:${READING}`, 'all:tasks'] };
    const lessons = async () => {
        await device.receive('task_series', [{ id: READING, name: 'Reading', family_member_id: ELI, created_at: at('01:00') }]);
        await device.receive('tasks', [[CHAPTER, 'Chapter two'], [ESSAY, 'Essay']].map(([id, title], sort_order) => ({ id, task_series_id: READING, title, sort_order, is_day_break: 0, workflow_state: 'not_started', last_active_state: 'not_started', created_at: at('01:00') })));
    };
    /** Dana asked about the task this morning, and Eli has not seen it yet. */
    const question = async () => {
        await lessons();
        await device.receive('messages', [message(ASKED, DIRECT, DANA, 'How far are you?', '11:00', about)]);
    };
    const sent = () => requests('/messages').at(-1);

    it('says so over it, and an answer to one just seen is about the same with nothing chosen', async () => {
        await open(eli, {}, question);
        await openThread(DIRECT);
        expect(await bubble(ASKED).findByText('Reading · Not started')).toBeInTheDocument();
        await press(button('About Chapter two. Open it', bubble(ASKED)));
        expect(router.push).toHaveBeenLastCalledWith({ pathname: '/about', params: { address: chapter.address, name: 'Chapter two', within: `series:${READING}`, discuss: '' } });
        // Over the field, before a word is written.
        expect(await screen.findByRole('button', { name: 'Not about Chapter two' })).toBeInTheDocument();
        await write('Message', 'Page nine');
        await press(button('Send message'));
        await waitFor(() => expect(sent()).toMatchObject({ threadId: DIRECT, body: 'Page nine', about: { address: chapter.address, name: 'Chapter two' } }));
    });

    it('is taken off at a press, offered again, and nothing says that it was', async () => {
        await open(eli, {}, question);
        await openThread(DIRECT);
        await press(await screen.findByRole('button', { name: 'Not about Chapter two' }));
        expect(screen.queryByRole('button', { name: 'Not about Chapter two' })).toBeNull();
        expect(button('About Chapter two', within(screen.getByTestId('offered')))).toBeInTheDocument();
        await write('Message', 'Can I go out?');
        await press(button('Send message'));
        await waitFor(() => expect(sent()).toMatchObject({ body: 'Can I go out?', about: null }));
    });

    it('is chosen from what is in the app', async () => {
        await open(eli, {}, lessons);
        await openThread(FAMILY);
        await press(button('Add something'));
        await press(button('Something in the app'));
        const picker = within(screen.getByTestId('thing-picker'));
        await write('Search chores, events, tasks and files', 'essay');
        await press(await picker.findByRole('button', { name: 'Essay, Reading · Not started' }));
        expect(await screen.findByRole('button', { name: 'Not about Essay' })).toBeInTheDocument();
        await write('Message', 'Done!');
        await press(button('Send message'));
        await waitFor(() => expect(sent()).toMatchObject({ body: 'Done!', about: { address: `task:${ESSAY}`, name: 'Essay' } }));
    });

    it('is changed for one already sent', async () => {
        await open(eli, {}, lessons);
        await openThread(FAMILY);
        await press(button('This is about…', await menuOf(ANSWER)));
        const picker = within(screen.getByTestId('thing-picker'));
        // It is about nothing, so there is nothing to take off.
        expect(picker.queryByRole('button', { name: 'Nothing in particular' })).toBeNull();
        await write('Search chores, events, tasks and files', 'chapter');
        await press(await picker.findByRole('button', { name: /^Chapter two/ }));
        await waitFor(() => expect(requests('/about')).toEqual([{ about: expect.objectContaining({ address: chapter.address, name: 'Chapter two' }) }]));
    });

    const page = { address: chapter.address, name: 'Chapter two', within: `series:${READING}`, discuss: '1' };
    const onIt = () => within(screen.getByTestId('thing-messages'));

    it('has everything said about it on its own page, each leading to where it was said', async () => {
        await open(eli, page, async () => {
            await question();
            await device.receive('messages', [message(OTHER, KIDS, FAY, 'Is it any good?', '11:30', about)]);
        }, { Page: About });
        expect(await onIt().findByText('How far are you?')).toBeInTheDocument();
        expect(onIt().getAllByTestId(/^message-0/).map((row) => row.getAttribute('data-testid'))).toEqual([`message-${ASKED}`, `message-${OTHER}`]);
        // Who each was said between, and nothing on each that says what this page is.
        expect(onIt().getByText('You and Dana')).toBeInTheDocument();
        expect(onIt().queryByTestId('about')).toBeNull();
        await press(screen.getByTestId(`bubble-${OTHER}`));
        expect(router.dismissTo).toHaveBeenLastCalledWith({ pathname: '/messages', params: { threadId: KIDS, messageId: OTHER, backTo: chapter.address, backName: 'Chapter two' } });
        // To where it is in the app.
        await press(await screen.findByRole('button', { name: 'Open in Reading' }));
        expect(router.replace).toHaveBeenLastCalledWith({ pathname: '/task-series/series', params: expect.objectContaining({ seriesId: READING, at: chapter.address, from: 'Messages' }) });
    });

    it('goes from there to exactly those whose faces are on', async () => {
        await open(eli, page, question, { Page: About });
        await onIt().findByText('How far are you?');
        const face = (name: string) => within(screen.getByTestId('faces')).getByRole('checkbox', { name });
        // As it was last discussed.
        await waitFor(() => expect(face('Dana')).toHaveAttribute('aria-checked', 'true'));
        expect(face('Fay')).toHaveAttribute('aria-checked', 'false');
        await write('Message about Chapter two', 'Nearly done');
        await press(button('Send message'));
        await waitFor(() => expect(sent()).toMatchObject({ threadId: DIRECT, body: 'Nearly done', about: { address: chapter.address } }));

        await press(face('Fay'));
        await write('Message about Chapter two', 'Shall we read it together?');
        await press(button('Send message'));
        // Those three already have a conversation: the whole family's, as it happens.
        await waitFor(() => expect(sent()).toMatchObject({ threadId: FAMILY, body: 'Shall we read it together?' }));
        expect(requests('/threads')).toEqual([]);

        await press(face('Dana'));
        await press(face('Fay'));
        await write('Message about Chapter two', 'To nobody');
        expect(button('Send message')).toHaveAttribute('aria-disabled', 'true');
    });

    it('starts a conversation for people who have none, and keeps what was written if it cannot', async () => {
        answers['/threads'] = () => ({ status: 503, body: { error: 'Changes are paused.' } });
        await open(eli, page, lessons, { Page: About });
        expect(await screen.findByText('Nobody has said anything about this yet.')).toBeInTheDocument();
        await press(screen.getByRole('checkbox', { name: 'Fay' }));
        await write('Message about Chapter two', 'Is it any good?');
        await press(button('Send message'));
        await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('Unable to start the conversation', 'Changes are paused.'));
        expect(screen.getByLabelText('Message about Chapter two')).toHaveValue('Is it any good?');
        expect(requests('/messages')).toEqual([]);

        answers['/threads'] = () => ({ status: 200, body: { threadId: NEW } });
        await press(button('Send message'));
        await waitFor(() => expect(sent()).toMatchObject({ threadId: NEW, body: 'Is it any good?' }));
        expect(requests('/threads').at(-1)).toEqual({ threadType: 'between', participantIds: [FAY] });
        expect(screen.getByLabelText('Message about Chapter two')).toHaveValue('');
    });

    it('comes to the message it was opened for, and back to the thing it came from', async () => {
        await open(eli, { threadId: DIRECT, messageId: ASKED, backTo: chapter.address, backName: 'Chapter two' }, question);
        expect(await screen.findByTestId(`message-${ASKED}`)).toBeInTheDocument();
        expect(router.setParams).toHaveBeenCalledWith({ threadId: undefined, messageId: undefined, backTo: undefined, backName: undefined });
        await waitFor(() => expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ index: 0 })));
        await press(button('Back to Chapter two'));
        expect(router.push).toHaveBeenLastCalledWith({ pathname: '/about', params: { address: chapter.address, name: 'Chapter two', within: '', discuss: '1' } });
        expect(screen.queryByRole('button', { name: 'Back to Chapter two' })).toBeNull();
    });
});

describe('a chore or an event that is talked about', () => {
    const [DISHES, LESSON, DENTIST, PLATES, POTS, SCALES] = [71, 72, 73, 74, 75, 76].map(uuid);
    const TODAY = '2027-03-10';
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const local = (time: string) => new Date(time).toISOString();
    const created_at = at('01:00');
    const about = (address: string, about_name: string, ...within: string[]) => ({ about: address, about_name, about_within: JSON.stringify(within) });
    const onIt = () => within(screen.getByTestId('thing-messages'));
    const sent = () => requests('/messages').at(-1);
    beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TODAY}T12:00:00`) }));
    afterEach(() => void vi.useRealTimers());
    const which = async (name: string) => within(await screen.findByRole('radiogroup', { name: 'Messages about' })).getByRole('radio', { name });

    const chores = async () => {
        await device.receive('settings', [{ id: 'householdTimeZone', value: JSON.stringify(zone) }]);
        await device.receive('chores', [{ id: DISHES, title: 'Dishes', description: 'Pots too', sort_order: 0, exdates: '[]', hide_from_day_list: 0, created_at }]);
        await device.receive('chore_versions', [{ id: `${DISHES}.2027-03-01`, chore_id: DISHES, effective_from: '2027-03-01', start_date: '2027-03-01', rrule: 'FREQ=DAILY', is_ended: 0, assignee_ids: JSON.stringify([ELI, FAY]), rotation_type: 'none', is_joint: 0, is_up_for_grabs: 0, reward_type: 'weight', weight: 2, changed_at: created_at }]);
        await device.receive('messages', [
            message(PLATES, DIRECT, DANA, 'Mind the plates', '10:00', about(`chore_on:${DISHES}.${TODAY}`, 'Dishes', `chore:${DISHES}`, 'all:chores')),
            message(POTS, DIRECT, ELI, 'Who does the pots?', '10:30', about(`chore:${DISHES}`, 'Dishes', 'all:chores')),
        ]);
    };
    const events = async () => {
        const event = (id: string, title: string, more: object) => ({ id, title, status: 'confirmed', event_type: 'default', visibility: 'default', transparency: 'opaque', sequence: 0, rdates: '[]', exdates: '[]', source_read_only: 0, created_at, updated_at: created_at, time_zone: zone, ...more });
        await device.receive('calendar_items', [event(LESSON, 'Piano lesson', { starts_at: local('2027-03-03T16:00:00'), ends_at: local('2027-03-03T17:00:00'), rrule: 'FREQ=WEEKLY;BYDAY=WE', location: 'Studio two' })]);
        await device.receive('calendar_items', [event(DENTIST, 'Dentist', { starts_at: local('2027-03-11T09:00:00'), ends_at: local('2027-03-11T10:00:00') })]);
        await device.receive('messages', [message(SCALES, DIRECT, DANA, 'Bring the scales book', '10:00', about(`event_on:${LESSON}.2027-03-17`, 'Piano lesson', `event:${LESSON}`, 'all:calendar'))]);
    };
    const dishes = { address: `chore_on:${DISHES}.${TODAY}`, name: 'Dishes', within: `chore:${DISHES} all:chores`, discuss: '1' };

    it('is checked off on its page as on its card, and led to where it is', async () => {
        await open(eli, dishes, chores, { Page: About });
        const view = within(await screen.findByTestId('chore-view'));
        expect(view.getByText('Wednesday, March 10')).toBeInTheDocument();
        expect(view.getByText('Every day')).toBeInTheDocument();
        expect(view.getByText('Pots too')).toBeInTheDocument();
        expect(view.getByText('XP +2')).toBeInTheDocument();
        await press(button('Mark done for Eli on Dishes'));
        expect(await screen.findByRole('button', { name: 'Mark not done for Eli on Dishes' })).toBeInTheDocument();
        expect(await device.rows('SELECT chore_id, completed_by, date_due FROM chore_completions')).toEqual([{ chore_id: DISHES, completed_by: ELI, date_due: TODAY }]);
        await press(button('Open in Chores'));
        expect(router.dismissTo).toHaveBeenLastCalledWith({ pathname: '/chores', params: { at: dishes.address, backTo: 'messages' } });
    });

    it('has the messages of this time, or of every time, and the next is about what is chosen', async () => {
        await open(eli, dishes, chores, { Page: About });
        expect(await onIt().findByText('Mind the plates')).toBeInTheDocument();
        expect(onIt().queryByText('Who does the pots?')).toBeNull();
        expect(await which('This time')).toHaveAttribute('aria-checked', 'true');
        await press(await which('Every time'));
        expect(await onIt().findByText('Who does the pots?')).toBeInTheDocument();
        // The day it was opened on stays in view over them.
        expect(within(screen.getByTestId('chore-view')).getByText('Wednesday, March 10')).toBeInTheDocument();
        await write('Message about Dishes', 'I will');
        await waitFor(() => expect(button('Send message')).not.toHaveAttribute('aria-disabled', 'true'));
        await press(button('Send message'));
        await waitFor(() => expect(sent()).toMatchObject({ threadId: DIRECT, body: 'I will', about: { address: `chore:${DISHES}`, name: 'Dishes' } }));
    });

    it('as a whole says how often it comes, whose it is and when it is next, with nothing to check off', async () => {
        await open(eli, { address: `chore:${DISHES}`, name: 'Dishes', within: 'all:chores' }, chores, { Page: About });
        const view = within(await screen.findByTestId('chore-view'));
        expect(view.getByText('Every day')).toBeInTheDocument();
        expect(view.getByText('Eli and Fay')).toBeInTheDocument();
        expect(view.getByText('Next due Wednesday, March 10 · Eli and Fay')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /^Mark/ })).toBeNull();
        expect(screen.queryByRole('radiogroup')).toBeNull();
    });

    it('is read on the event’s page, and edited there by a parent only', async () => {
        const lesson = { address: `event_on:${LESSON}.2027-03-17`, name: 'Piano lesson', within: `event:${LESSON} all:calendar` };
        await open(eli, lesson, events, { Page: About });
        const view = within(await screen.findByTestId('event-view'));
        expect(view.getByText('Wednesday, March 17')).toBeInTheDocument();
        expect(view.getByText('Studio two')).toBeInTheDocument();
        expect(view.getByText('Every week on Wednesday')).toBeInTheDocument();
        expect(await onIt().findByText('Bring the scales book')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Edit event' })).toBeNull();
        await press(button('Show on the calendar'));
        expect(router.dismissTo).toHaveBeenLastCalledWith({ pathname: '/calendar', params: { at: lesson.address, backTo: 'messages' } });
        cleanup();
        await device.close();

        await open(dana, { address: `event:${DENTIST}`, name: 'Dentist', within: 'all:calendar' }, events, { Page: About });
        await press(await screen.findByRole('button', { name: 'Edit event' }));
        expect(within(await screen.findByTestId('calendar-event-form')).getByDisplayValue('Dentist')).toBeInTheDocument();
    });
});

describe('a conversation narrowed to what was said about something', () => {
    const [READING, CHAPTER, PAGE_ONE] = [51, 52, 53].map(uuid);
    const [LOW, FIRST, ITSELF, LAST] = [61, 62, 63, 64].map(uuid);
    const about = (address: string, name: string, ...within: string[]) => ({ about: address, about_name: name, about_within: JSON.stringify(within) });
    const talk = async () => {
        await device.receive('task_series', [{ id: READING, name: 'Reading', family_member_id: ELI, created_at: at('01:00') }]);
        await device.receive('tasks', [[CHAPTER, 'Chapter one', null], [PAGE_ONE, 'Page one', CHAPTER]].map(([id, title, parent_task_id], sort_order) => ({ id, task_series_id: READING, parent_task_id, title, sort_order, is_day_break: 0, workflow_state: 'not_started', last_active_state: 'not_started', created_at: at('01:00') })));
        await device.receive('messages', [
            message(LOW, DIRECT, DANA, 'We are out of milk', '06:00'),
            message(FIRST, DIRECT, ELI, 'Is page one short?', '06:10', about(`task:${PAGE_ONE}`, 'Page one', `task:${CHAPTER}`, `series:${READING}`, 'all:tasks')),
            message(ITSELF, DIRECT, DANA, 'How is chapter one?', '06:20', about(`task:${CHAPTER}`, 'Chapter one', `series:${READING}`, 'all:tasks')),
            message(LAST, DIRECT, ELI, 'Shoes by the door', '06:30'),
        ]);
    };
    const inOrder = () => screen.getAllByTestId(/^message-0/).map((row) => row.getAttribute('data-testid')!.slice('message-'.length));
    const line = (name: string) => within(screen.getByTestId(`filter-${name}`)).getAllByRole('button').map((each) => each.getAttribute('aria-label'));
    const bar = () => within(screen.getByTestId('filter-bar'));

    it('opens on the thing whose label was held, with each step up and how many messages it has', async () => {
        await open(eli, {}, talk);
        await openThread(DIRECT);
        await hold(await bubble(FIRST).findByRole('button', { name: 'About Page one. Open it' }));
        await waitFor(() => expect(line('Just this')).toEqual(['Page one, 1 message']));
        expect(line('Task series')).toEqual(['Chapter one, 2 messages', 'Reading, 2 messages', 'All task series, 2 messages']);
        expect(line('Everything')).toEqual(['Anything in the app, 2 messages', 'All messages, 4 messages']);
        await waitFor(() => expect(inOrder()).toEqual([FIRST]));
        await press(button('Chapter one, 2 messages'));
        await waitFor(() => expect(inOrder()).toEqual([FIRST, ITSELF]));
        // Without what is in it.
        await press(screen.getByRole('checkbox', { name: 'Include everything in it' }));
        await waitFor(() => expect(inOrder()).toEqual([ITSELF]));
        expect(line('Task series')).toEqual(['Chapter one, 1 message', 'Reading, 0 messages', 'All task series, 0 messages']);
        await press(button('Done'));
        expect(button('Showing Chapter one · 1 message. Change it')).toBeInTheDocument();
        await press(button('Stop filtering'));
        await waitFor(() => expect(inOrder()).toEqual([LOW, FIRST, ITSELF, LAST]));
        expect(screen.queryByTestId('filter-bar')).toBeNull();
    });

    it('starts from what was talked about lately or a kind, and steps through the matches in the conversation', async () => {
        await open(eli, {}, talk);
        await openThread(DIRECT);
        await press(button('Filter this conversation'));
        await waitFor(() => expect(line('Lately')).toEqual(['Chapter one, 2 messages', 'Page one, 1 message']));
        expect(line('Kinds')).toEqual(['Task series, 2 messages', 'Chores, 0 messages', 'Calendar, 0 messages', 'Money, 0 messages']);
        await press(button('Task series, 2 messages'));
        await press(button('In the conversation'));
        await press(button('Done'));
        // Everything is there, and it is at the latest of them.
        await waitFor(() => expect(inOrder()).toEqual([LOW, FIRST, ITSELF, LAST]));
        expect(bar().getByText('2 of 2')).toBeInTheDocument();
        expect(button('The match after', bar())).toHaveAttribute('aria-disabled', 'true');
        await press(button('The match before', bar()));
        expect(bar().getByText('1 of 2')).toBeInTheDocument();
        // From the bottom up: the day, and then the oldest but one.
        await waitFor(() => expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ index: 2 })));
    });

    it('narrows to one person, and shows what is sent even where it does not belong', async () => {
        await open(eli, {}, talk);
        await openThread(DIRECT);
        await press(button('Filter this conversation'));
        await waitFor(() => expect(line('From')).toEqual(['Anyone', 'Dana', 'You']));
        await press(button('Dana', within(screen.getByTestId('filter-From'))));
        await press(button('Done'));
        await waitFor(() => expect(inOrder()).toEqual([LOW, ITSELF]));
        expect(button('Showing All messages from Dana · 2 messages. Change it')).toBeInTheDocument();
        await write('Message', 'I will buy some');
        await press(button('Send message'));
        await waitFor(() => expect(screen.queryByTestId('filter-bar')).toBeNull());
        expect(screen.getByText('I will buy some')).toBeInTheDocument();
    });

    it('is gone again when nothing was chosen, and does not count what it hides as read', async () => {
        await open(eli, {}, talk);
        await openThread(DIRECT);
        const readSoFar = requests('/read').length;
        await press(button('Filter this conversation'));
        await press(button('Done'));
        expect(screen.queryByTestId('filter-bar')).toBeNull();
        await press(button('Filter this conversation'));
        await press(await screen.findByRole('button', { name: 'Task series, 2 messages' }));
        await press(button('Done'));
        await device.receive('messages', [message(RULES, DIRECT, DANA, 'Dinner', '11:50')]);
        await waitFor(() => expect(inOrder()).toEqual([FIRST, ITSELF]));
        expect(requests('/read')).toHaveLength(readSoFar);
        await press(button('Stop filtering'));
        await waitFor(() => expect(requests('/read').at(-1)).toEqual({ threadId: DIRECT, lastReadMessageId: RULES }));
    });
});
