// @vitest-environment jsdom

import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Principal } from '@family-organizer/data';
import type { TestDevice } from '@/test/utils/device';
import { openScreenDevice } from '@/test/utils/screen-device';
import { Phone, phoneSession } from '@/test/utils/phone-session';
import { Alert } from '@/test/utils/react-native';
import { Messages } from '../../../mobile/src/powersync/messages/Messages';

// The phone's Messages tab, over a real local database. What only the server does is answered for by a stand-in that
// writes down what it was asked. React Native is stood in for, so this is what the screen says and does, not how it looks.

const { router, params, files, network, front } = vi.hoisted(() => ({
    router: { setParams: vi.fn() },
    params: { current: {} as Record<string, unknown> },
    files: { pick: vi.fn(), send: vi.fn() },
    network: { isOnline: true, isOffline: false },
    /** Whether the tab is the one being looked at. */
    front: { is: true, listeners: new Set<() => void>() },
}));
vi.mock('react-native', () => import('@/test/utils/react-native'));
vi.mock('react-native-safe-area-context', async () => ({ SafeAreaView: (await import('@/test/utils/react-native')).View }));
vi.mock('expo-router', async () => {
    const { useEffect, useState } = await import('react');
    return {
        router,
        useLocalSearchParams: () => params.current,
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
    },
}));
vi.mock('../../../mobile/src/lib/attachments', () => ({
    pickAttachmentDocuments: files.pick, pickLibraryMedia: files.pick, captureCameraImage: files.pick, captureCameraVideo: files.pick, uploadPendingAttachments: files.send,
}));
vi.mock('../../../mobile/src/components/AttachmentPreviewModal', () => ({ AttachmentPreviewModal: ({ attachment }: any) => (attachment ? <div role="dialog">Showing {attachment.name}</div> : null) }));
vi.mock('../../../mobile/src/components/AvatarPhotoImage', () => ({ AvatarPhotoImage: ({ fallback }: any) => fallback }));
vi.mock('../../../mobile/src/powersync/calendar/ModalSheet', () => ({ ModalSheet: ({ header, children }: any) => <div>{header}{children}</div> }));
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

async function open(principal: Principal, wanted: Record<string, unknown> = {}, prepare?: () => Promise<void>, { frozen = false } = {}) {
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
    render(<Phone manager={manager} frozen={frozen}><Messages /></Phone>);
    await screen.findAllByText(/./);
    await waitFor(() => expect(screen.queryByText(/^(Loading|Opening)/)).toBeNull());
    return manager;
}
const press = (element: HTMLElement) => act(async () => void fireEvent.click(element));
const button = (name: string | RegExp, inside: { getByRole: typeof screen.getByRole } = screen) => inside.getByRole('button', { name });
const write = (label: string, value: string) => act(async () => void fireEvent.change(screen.getByLabelText(label), { target: { value } }));
const openThread = async (id: string) => {
    await press(await screen.findByTestId(`thread-${id}`));
    return within(await screen.findByTestId('messages'));
};
const bubble = (id: string) => within(screen.getByTestId(`message-${id}`));
const listed = () => screen.queryAllByTestId(/^thread-/).map((row) => row.getAttribute('data-testid')!.slice('thread-'.length));
const answerAlert = (label: string) => act(async () => Alert.alert.mock.calls.at(-1)![2].find(({ text }: { text: string }) => text === label).onPress());

beforeEach(() => {
    asked = [];
    answers = {};
    vi.clearAllMocks();
    files.send.mockImplementation(async (picked: Array<{ name: string }>) => picked.map(({ name }) => ({ id: uuid(90), name, url: `files/${name}`, type: 'image/png' })));
    Object.assign(network, { isOnline: true, isOffline: false });
    front.is = true;
    localStorage.clear();
});
afterEach(async () => {
    cleanup();
    await device?.close();
});

describe('the list of threads', () => {
    it('opens on the list, newest first, and says which have something new', async () => {
        await open(eli);
        expect(listed()).toEqual([FAMILY, DIRECT, KIDS]);
        expect(button('Family, unread. See you there')).toBeInTheDocument();
        // Two people’s thread goes by whoever is not reading it. Eli has seen what is in it.
        expect(button('Dana. Shoes by the door')).toBeInTheDocument();
        expect(screen.getByText('Direct message with Dana')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Parents' })).toBeNull();
    });

    it('puts pinned threads first, leaves out those put away, and finds one by a person’s name', async () => {
        await open(eli, {}, async () => {
            const place = (thread: string, more: object) => ({ id: `${thread}.${ELI}`, thread_id: thread, family_member_id: ELI, member_role: 'member', joined_at: at('01:00'), is_archived: 0, ...more });
            await device.receive('message_thread_members', [place(KIDS, { pinned_at: at('10:00') }), place(DIRECT, { is_archived: 1 })]);
        });
        expect(listed()).toEqual([KIDS, FAMILY]);
        await write('Search threads', 'rope');
        expect(listed()).toEqual([KIDS]);
        await write('Search threads', 'nothing like it');
        expect(screen.getByText('No thread matches.')).toBeInTheDocument();
    });

    it('goes back to the list from a thread', async () => {
        await open(eli);
        await openThread(FAMILY);
        expect(listed()).toEqual([]);
        await press(button('Back to messages'));
        expect(listed()).toEqual([FAMILY, DIRECT, KIDS]);
    });

    it('opens on the thread another tab asked for, once', async () => {
        await open(eli, { threadId: DIRECT });
        expect(await screen.findByText('No messages in this thread yet.')).toBeInTheDocument();
        expect(router.setParams).toHaveBeenCalledWith({ threadId: undefined });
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

describe('a new thread', () => {
    it('starts one with someone, and opens it as it arrives', async () => {
        answers['/threads'] = () => ({ status: 200, body: { threadId: NEW } });
        await open(eli);
        await press(button('New'));
        expect(button('Create')).toHaveAttribute('aria-disabled', 'true');
        const people = within(screen.getByTestId('new-thread'));
        expect(people.queryByRole('button', { name: 'Eli' })).toBeNull();
        await press(button('Dana', people));
        await press(button('Fay', people));
        await press(button('Create'));
        // One person only: the last one chosen.
        expect(requests('/threads')).toEqual([{ threadType: 'direct', participantIds: [FAY] }]);
        expect(await screen.findByText('Opening the thread…')).toBeInTheDocument();
        await device.receive('message_threads', [{ id: NEW, thread_type: 'direct', title: 'Eli & Fay', created_at: NOW }]);
        await device.receive('message_thread_members', [ELI, FAY].map((person) => ({ id: `${NEW}.${person}`, thread_id: NEW, family_member_id: person, member_role: 'member', is_archived: 0, joined_at: NOW })));
        expect(await screen.findByLabelText('Message')).toBeInTheDocument();
        expect(screen.getByText('Direct message with Fay')).toBeInTheDocument();
    });

    it('starts a group with a title, and says when it could not', async () => {
        answers['/threads'] = () => ({ status: 503, body: { error: 'Changes are paused.' } });
        await open(eli);
        await press(button('Group'));
        await write('Group title', ' Treehouse ');
        const people = within(screen.getByTestId('new-thread'));
        await press(button('Dana', people));
        await press(button('Fay', people));
        await press(button('Create'));
        expect(requests('/threads')).toEqual([{ threadType: 'group', participantIds: [DANA, FAY], title: 'Treehouse' }]);
        expect(Alert.alert).toHaveBeenCalledWith('Unable to create thread', 'Changes are paused.');
        expect(screen.getByLabelText('Group title')).toHaveValue(' Treehouse ');
    });
});

describe('a thread', () => {
    it('shows its messages oldest to newest, with what each answers, and marks it read', async () => {
        await open(eli);
        const messages = await openThread(FAMILY);
        expect(messages.getAllByTestId(/^message-0/).map((row) => row.getAttribute('data-testid'))).toEqual([`message-${HELLO}`, `message-${ANSWER}`]);
        expect(bubble(HELLO).getByText('Urgent')).toBeInTheDocument();
        expect(bubble(ANSWER).getByText('Reply to Dana')).toBeInTheDocument();
        expect(bubble(ANSWER).getByText('Dinner at six?')).toBeInTheDocument();
        await waitFor(() => expect(requests('/read')).toEqual([{ threadId: FAMILY, lastReadMessageId: ANSWER }]));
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

    it('reads further back as its top is reached, and searches all of it', async () => {
        await open(eli, {}, () => device.receive('messages', Array.from({ length: 150 }, (_, index) => message(uuid(1000 + index), DIRECT, DANA, index === 0 ? 'The very first' : `Note ${index}`, `0${Math.floor(index / 60)}:${String(index % 60).padStart(2, '0')}`))));
        const messages = await openThread(DIRECT);
        expect(messages.getAllByTestId(/^message-0/)).toHaveLength(100);
        expect(screen.queryByText('The very first')).toBeNull();
        await press(button('Search'));
        await write('Search this thread', 'very first');
        expect(await screen.findByText('The very first')).toBeInTheDocument();
        expect(screen.getAllByTestId(/^message-0/)).toHaveLength(1);
        await press(button('Search'));
        await waitFor(() => expect(screen.getAllByTestId(/^message-0/)).toHaveLength(100));
        await press(button('Reach the end'));
        await waitFor(() => expect(screen.getAllByTestId(/^message-0/)).toHaveLength(150));
    });

    it('says who else is there and who is writing', async () => {
        answers['/presence'] = () => ({ status: 200, body: { peers: [{ familyMemberId: DANA, name: 'Dana', avatarUrl: '', composing: true }, { familyMemberId: FAY, name: 'Fay', avatarUrl: '', composing: false }] } });
        await open(eli);
        await openThread(FAMILY);
        expect(await screen.findByText('Online now: Dana, Fay')).toBeInTheDocument();
        expect(screen.getByText('Dana is typing…')).toBeInTheDocument();
    });

    it('pins it, and says when that could not be done', async () => {
        await open(eli);
        await openThread(FAMILY);
        await press(button('Pin'));
        expect(requests('/preferences')).toEqual([{ threadId: FAMILY, isPinned: true }]);
        answers['/preferences'] = () => ({ status: 503, body: { error: 'Changes are paused.' } });
        await press(button('Pin'));
        expect(Alert.alert).toHaveBeenCalledWith('Unable to update thread', 'Changes are paused.');
    });
});

describe('what can be done with a message', () => {
    it('reacts, and answers', async () => {
        await open(eli, {}, () => device.receive('message_reactions', [{ id: `${HELLO}.${ELI}.👍`, message_id: HELLO, family_member_id: ELI, emoji: '👍', created_at: NOW }]));
        await openThread(FAMILY);
        expect(button('👍, 1', bubble(HELLO))).toHaveAttribute('aria-selected', 'true');
        await press(button('❤️', bubble(HELLO)));
        expect(requests('/reactions')).toEqual([{ emoji: '❤️' }]);
        await press(button('Reply', bubble(HELLO)));
        const composer = within(screen.getByTestId('message-composer'));
        expect(composer.getByText('Replying to Dana')).toBeInTheDocument();
        await write('Message', 'Yes');
        await press(button('Send'));
        expect(requests('/messages')).toEqual([expect.objectContaining({ threadId: FAMILY, body: 'Yes', replyToMessageId: HELLO, importance: 'normal', attachments: [] })]);
        expect(composer.queryByText('Replying to Dana')).toBeNull();
    });

    it('lets its writer change it or take it down while there is time, and nobody else', async () => {
        await open(eli);
        await openThread(FAMILY);
        expect(bubble(HELLO).queryByRole('button', { name: 'Edit' })).toBeNull();
        expect(bubble(HELLO).queryByRole('button', { name: 'Remove' })).toBeNull();
        await press(button('Edit', bubble(ANSWER)));
        await write('Edit message', 'See you at seven');
        await press(button('Save', bubble(ANSWER)));
        expect(requests('/edit')).toEqual([{ body: 'See you at seven' }]);
        await press(button('Remove', bubble(ANSWER)));
        expect(requests('/remove')).toEqual([]);
        await answerAlert('Remove');
        expect(requests('/remove')).toHaveLength(1);
        await device.receive('messages', [message(ANSWER, FAMILY, ELI, '', '09:30', { deleted_at: NOW, removed_reason: 'Deleted by author' })]);
        expect(await screen.findByText('Deleted by author')).toBeInTheDocument();
        expect(within(screen.getByTestId(`message-${ANSWER}`)).queryAllByRole('button')).toEqual([]);
    });

    it('is no longer theirs to change once the time is up', async () => {
        await open(eli, {}, () => device.receive('messages', [message(ANSWER, FAMILY, ELI, 'See you there', '09:30', { editable_until: at('11:59') })]));
        await openThread(FAMILY);
        await waitFor(() => expect(bubble(ANSWER).queryByRole('button', { name: 'Edit' })).toBeNull());
        expect(bubble(ANSWER).queryByRole('button', { name: 'Remove' })).toBeNull();
    });

    it('asks for an acknowledgment until it is given, and says who gave one', async () => {
        const rules = message(RULES, FAMILY, DANA, 'Bikes stay out of the road', '10:00', { importance: 'needs_ack' });
        const from = (person: string) => ({ id: `${RULES}.${person}.acknowledged`, message_id: RULES, family_member_id: person, kind: 'acknowledged', created_at: person === FAY ? at('10:01') : at('10:02') });
        await open(eli, {}, async () => {
            await device.receive('messages', [rules]);
            await device.receive('message_acknowledgements', [from(FAY)]);
        });
        await openThread(FAMILY);
        expect(bubble(RULES).getByText('Acknowledged by Fay')).toBeInTheDocument();
        await press(button('Acknowledge', bubble(RULES)));
        expect(requests('/acknowledge')).toEqual([{ messageId: RULES, kind: 'acknowledged' }]);
        await device.receive('message_acknowledgements', [from(ELI)]);
        expect(await screen.findByText('Acknowledged by Fay, Eli')).toBeInTheDocument();
        expect(bubble(RULES).queryByRole('button', { name: 'Acknowledge' })).toBeNull();
    });

    it('opens a file that came with it', async () => {
        await open(eli, {}, () => device.receive('message_attachments', [{ id: uuid(80), message_id: HELLO, name: 'menu.png', type: 'image/png', kind: 'image', url: 'files/menu.png', created_at: NOW }]));
        await openThread(FAMILY);
        await press(button('Open menu.png'));
        expect(screen.getByRole('dialog')).toHaveTextContent('Showing menu.png');
    });
});

describe('writing a message', () => {
    it('sends it with its files, and starts afresh', async () => {
        files.pick.mockResolvedValue([{ uri: 'file:///rope.png', name: 'rope.png' }]);
        await open(eli);
        await openThread(FAMILY);
        expect(button('Send')).toHaveAttribute('aria-disabled', 'true');
        await press(button('Add files'));
        // How much a message matters is a parent's to say.
        expect(screen.queryByRole('button', { name: 'Announcement' })).toBeNull();
        await press(button('Library'));
        await write('Message', 'Found it');
        await press(button('Send'));
        expect(requests('/messages')).toEqual([expect.objectContaining({ body: 'Found it', attachments: [expect.objectContaining({ name: 'rope.png' })] })]);
        expect(screen.getByLabelText('Message')).toHaveValue('');
        expect(screen.queryByRole('button', { name: 'Remove rope.png' })).toBeNull();
    });

    it('keeps what could not be sent, and sends it again as the same message', async () => {
        files.pick.mockResolvedValue([{ uri: 'file:///rope.png', name: 'rope.png' }]);
        answers['/messages/messages'] = () => { throw new Error('The line went dead.'); };
        await open(eli);
        await openThread(FAMILY);
        await press(button('Add files'));
        await press(button('Docs'));
        await write('Message', 'On my way');
        await press(button('Send'));
        expect(Alert.alert).toHaveBeenCalledWith('Unable to send message', 'This needs a connection. Try again when you are back online.');
        expect(screen.getByLabelText('Message')).toHaveValue('On my way');
        answers = {};
        await press(button('Send'));
        const [first, second] = requests('/messages');
        expect(second).toEqual(first);
        expect(files.send).toHaveBeenCalledOnce();
        // The same words said again later are another message.
        await write('Message', 'On my way');
        await press(button('Send'));
        expect(requests('/messages')[2].clientNonce).not.toBe(first.clientNonce);
    });

    it('keeps a half-written one for its writer, in its thread', async () => {
        await open(eli);
        await openThread(FAMILY);
        await write('Message', 'I was going to say');
        await waitFor(() => expect(localStorage).toHaveLength(1), { timeout: 2000 });
        await press(button('Back to messages'));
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

    it('lets a parent say how much it matters', async () => {
        await open(dana);
        await openThread(FAMILY);
        await press(button('Add files or set importance'));
        await press(button('Needs ack'));
        await write('Message', 'Shoes off inside');
        await press(button('Send'));
        expect(requests('/messages')).toEqual([expect.objectContaining({ importance: 'needs_ack' })]);
    });

    it('sends nothing while the server takes no changes', async () => {
        await open(eli, {}, undefined, { frozen: true });
        await openThread(FAMILY);
        await write('Message', 'Hello?');
        expect(button('Send')).toHaveAttribute('aria-disabled', 'true');
        expect(button('Pin')).toHaveAttribute('aria-disabled', 'true');
        expect(asked).toEqual([]);
    });
});

describe('a parent looking in', () => {
    it('sees threads they are not in only when they ask to, reads them, and joins to reply', async () => {
        await open(dana);
        expect(listed()).toEqual([FAMILY, DIRECT, PARENTS]);
        await press(button('Inbox'));
        expect(listed()).toEqual([FAMILY, DIRECT, KIDS, PARENTS]);
        await openThread(KIDS);
        expect(screen.getByText('You are reading this as a parent, and are not in it. Join it to reply.')).toBeInTheDocument();
        expect(screen.queryByLabelText('Message')).toBeNull();
        // Reading it leaves no trace in it, and the only thing to do with a message is to take it down.
        expect(requests('/read')).toEqual([]);
        expect(bubble(SECRET).getAllByRole('button').map((each) => each.textContent)).toEqual(['Remove']);
        await press(button('Join'));
        expect(requests('/watch')).toHaveLength(1);
        await device.receive('message_thread_members', [{ id: `${KIDS}.${DANA}`, thread_id: KIDS, family_member_id: DANA, member_role: 'watcher', is_archived: 0, joined_at: NOW }]);
        expect(await screen.findByLabelText('Message')).toBeInTheDocument();
        await press(button('Leave'));
        expect(asked.at(-1)![0]).toMatch(/\/watch$/);
        expect(listed()).toContain(KIDS);
    });
});

describe('how someone hears of messages', () => {
    it('is theirs to set: quiet hours, and how often', async () => {
        await open(eli);
        await press(button('Notify'));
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
        expect(screen.queryByText('Notification preferences')).toBeNull();
    });
});
