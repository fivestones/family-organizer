import { describe, expect, it } from 'vitest';
import {
    answeredInWords,
    arrangeThreads,
    conversationRows,
    deletedInWords,
    filesInWords,
    loudness,
    messageTime,
    playingTime,
    reactionsOn,
    receivedBy,
    textParts,
    threadInWords,
    threadPreview,
    threadTime,
    typingInWords,
    type Message,
    type MessageThread,
    type ThreadMember,
} from '@family-organizer/data';

const names = new Map([['dana', 'Dana'], ['eli', 'Eli'], ['fay', 'Fay'], ['gus', 'Gus']]);
// The times on a message are on the device's clock, wherever it is.
const at = (time: string, day = '2027-03-10') => new Date(`${day}T${time}:00`).toISOString();

const member = (familyMemberId: string, more: Partial<ThreadMember> = {}): ThreadMember => ({
    threadId: 'thread', familyMemberId, memberRole: 'member', notificationLevel: 'all', isArchived: false, pinnedAt: null, joinedAt: null, lastReadAt: null, lastReadMessageId: null, ...more,
});
const thread = (threadType: MessageThread['threadType'], title: string | null, people: string[], more: Partial<MessageThread> = {}): MessageThread => {
    const members = people.map((id) => member(id));
    return {
        id: 'thread', threadType, visibility: null, threadKey: null, title, linkedDomain: null, linkedEntityId: null, isClosed: false, createdBy: null,
        latestMessageAt: null, latestMessageAuthorId: null, latestMessagePreview: null, latestIsEvent: false, latestUrgentAt: null, createdAt: '', updatedAt: '', members, membership: members.find(({ familyMemberId }) => familyMemberId === 'eli') ?? null, ...more,
    };
};
const message = (id: string, authorId: string, createdAt: string, more: Partial<Message> = {}): Message => ({
    id, threadId: 'thread', authorId, body: id, importance: 'normal', isSystem: false, replyToId: null, clientNonce: null, createdAt, updatedAt: null, editedAt: null, editableUntil: null,
    deletedAt: null, removedBy: null, removedReason: null, attachments: [], reactions: [], acknowledgements: [], replyTo: null, ...more,
});

describe('what a thread is called', () => {
    it('is the other person for two, and what it was named for a group, with who is in it', () => {
        expect(threadInWords(thread('direct', 'Eli & Dana', ['eli', 'dana']), names, 'eli')).toMatchObject({ name: 'Dana', people: '', isOverseen: false });
        expect(threadInWords(thread('group', 'Treehouse', ['eli', 'dana', 'fay']), names, 'eli')).toMatchObject({ name: 'Treehouse', people: 'Dana, Fay, you' });
        expect(threadInWords(thread('family', 'Family', ['eli', 'dana', 'fay']), names, 'eli')).toMatchObject({ name: 'Family', people: 'Everyone in the family' });
    });

    it('is the others in it when nobody named it, once, whatever order they are in', () => {
        const unnamed = thread('group', 'Fay, Eli,  dana', ['eli', 'dana', 'fay']);
        expect(threadInWords(unnamed, names, 'eli')).toMatchObject({ name: 'Dana, Fay', people: '' });
        // One of its names alone is a name somebody gave it.
        expect(threadInWords({ ...unnamed, title: 'Fay' }, names, 'eli')).toMatchObject({ name: 'Fay', people: 'Dana, Fay, you' });
    });

    it('is the others in it when it was named for everyone, and one of those has since left the family', () => {
        expect(threadInWords(thread('group', 'Eli, Dana, Fay, Hal', ['eli', 'dana', 'fay']), names, 'eli')).toMatchObject({ name: 'Dana, Fay', people: '' });
        expect(threadInWords(thread('group', '', ['eli', 'dana', 'fay']), names, 'eli')).toMatchObject({ name: 'Dana, Fay', people: '' });
        // A name somebody gave it that has a comma in it, or some of its people.
        expect(threadInWords(thread('group', 'Dana, Fay', ['eli', 'dana', 'fay']), names, 'eli')).toMatchObject({ name: 'Dana, Fay', people: 'Dana, Fay, you' });
    });

    it('has everyone in it for a parent looking in, and leaves out who is only watching', () => {
        const looked = { ...thread('group', 'Eli, Fay', ['eli', 'fay']), membership: null };
        expect(threadInWords(looked, names, 'dana')).toMatchObject({ name: 'Eli, Fay', people: '', isOverseen: true });
        expect(threadInWords({ ...looked, members: [...looked.members, member('dana', { memberRole: 'watcher' })] }, names, 'eli').name).toBe('Fay');
    });
});

describe('the list of threads', () => {
    const said = (id: string, time: string, mine: Partial<ThreadMember> = {}) => {
        const one = thread('group', id, ['eli', 'dana'], { id, latestMessageAt: at(time), latestMessagePreview: 'Dinner' });
        return { ...one, membership: { ...one.members[0], ...mine } };
    };
    const threads = [
        said('Old', '08:00'),
        said('Pinned', '07:00', { pinnedAt: at('07:00') }),
        said('Put away', '10:00', { isArchived: true }),
        said('Put away and written in', '09:00', { isArchived: true }),
        { ...said('Theirs', '11:00'), membership: null },
        // Just made, with nothing in it yet.
        { ...said('New', '08:00'), latestMessageAt: null, latestMessagePreview: null, createdAt: at('11:30') },
    ];
    const listed = (search = '') => {
        const { pinned, chats, overseen, archived } = arrangeThreads(threads, { names, me: 'eli', unread: new Map([['Put away and written in', 1]]), search });
        return [pinned, chats, overseen, archived].map((list) => list.map(({ id }) => id));
    };

    it('has what is pinned first, and brings back an archived one when somebody writes in it', () => {
        expect(listed()).toEqual([['Pinned'], ['New', 'Put away and written in', 'Old'], ['Theirs'], ['Put away']]);
    });

    it('finds one by its name, its people and its newest message', () => {
        expect(listed('  old ')).toEqual([[], ['Old'], [], []]);
        expect(listed('dana').flat()).toHaveLength(6);
        expect(listed('dinner').flat()).toHaveLength(5);
    });
});

describe('the newest message in the list', () => {
    const latest = (threadType: MessageThread['threadType'], from: string, said: string) => thread(threadType, null, ['eli', 'dana', 'fay'], { latestMessageAuthorId: from, latestMessagePreview: said });

    it('says who it is from where there are more than two, and says a file by what it is', () => {
        expect(threadPreview(latest('group', 'dana', 'Dinner'), names, 'eli')).toBe('Dana: Dinner');
        expect(threadPreview(latest('direct', 'dana', 'Dinner'), names, 'eli')).toBe('Dinner');
        expect(threadPreview(latest('direct', 'eli', 'Dinner'), names, 'eli')).toBe('You: Dinner');
        expect(threadPreview(latest('group', 'fay', 'Attachment: IMG_2.jpeg'), names, 'eli')).toBe('Fay: 📷 Photo');
        expect(threadPreview(latest('group', 'fay', 'Attachment: song.m4a'), names, 'eli')).toBe('Fay: 🎤 Audio');
        expect(threadPreview(latest('group', 'fay', 'Attachment: Voice message.wav'), names, 'eli')).toBe('Fay: 🎤 Voice message');
        expect(threadPreview({ ...latest('group', 'fay', 'added Gus'), latestIsEvent: true }, names, 'eli')).toBe('Fay added Gus');
        expect(threadPreview({ ...latest('group', 'eli', 'added Gus'), latestIsEvent: true }, names, 'eli')).toBe('You added Gus');
        expect(threadPreview(thread('group', null, ['eli']), names, 'eli')).toBe('No messages yet');
    });
});

describe('when', () => {
    const now = Date.parse(at('12:00'));

    it('counts the minutes of the last hour, and then says the time', () => {
        expect(messageTime(at('12:00'), now + 20_000)).toBe('Now');
        expect(messageTime(at('11:55'), now)).toBe('5m');
        expect(messageTime(at('09:05'), now, 'en-US')).toMatch(/^9:05\sAM$/);
        // A device whose clock is a little behind the server's.
        expect(messageTime(at('12:01'), now)).toBe('Now');
    });

    it('is the time today, the weekday this week, and then the date', () => {
        const name = (moment: string | null) => threadTime(moment, now, { locale: 'en-US' });
        expect(name(at('09:05'))).toMatch(/^9:05\sAM$/);
        expect(name(at('09:05', '2027-03-04'))).toBe('Thu');
        expect(name(at('09:05', '2027-03-03'))).toBe('Mar 3');
        expect(name(at('09:05', '2026-12-31'))).toBe('Dec 31, 2026');
        expect(name(null)).toBe('');
    });
});

describe('a conversation', () => {
    it('stands what one person says in a few minutes together, under the day it was said', () => {
        const rows = conversationRows(
            [message('a', 'dana', at('23:58', '2027-03-08')), message('b', 'dana', at('00:00', '2027-03-09')), message('c', 'dana', at('09:00')), message('d', 'dana', at('09:02')), message('e', 'dana', at('09:06')), message('f', 'eli', at('09:06'))],
            { today: '2027-03-10', locale: 'en-US' }
        );
        expect(rows.map((row) => (row.type === 'day' ? row.name : row.type === 'event' ? row.key : `${row.key}${row.isFirst ? ' first' : ''}${row.isLast ? ' last' : ''}`))).toEqual([
            'Mon, Mar 8', 'a first last', 'Yesterday', 'b first last', 'Today', 'c first', 'd last', 'e first last', 'f first last',
        ]);
    });

    it('has what was done to it on a line of its own, between what was said', () => {
        const rows = conversationRows([message('a', 'dana', at('09:00')), message('b', 'dana', at('09:01'), { isSystem: true }), message('c', 'dana', at('09:02'))], { today: '2027-03-10', locale: 'en-US' });
        expect(rows.slice(1).map((row) => (row.type === 'message' ? [row.key, row.isFirst, row.isLast] : [row.key, row.type]))).toEqual([['a', true, true], ['b', 'event'], ['c', true, true]]);
    });

    it('says what a message answers, and what is in place of one that was deleted', () => {
        const photo = { id: '1', name: 'IMG_2.jpeg', type: 'image/jpeg', url: 'files/IMG_2.jpeg', kind: 'image' } as Message['attachments'][number];
        expect(answeredInWords(message(' Dinner ', 'dana', at('09:00')))).toBe('Dinner');
        expect(answeredInWords(message('', 'dana', at('09:00'), { attachments: [photo, photo] }))).toBe('📷 2 photos');
        expect(filesInWords([{ ...photo, kind: 'pdf', name: 'form.pdf' }])).toBe('📎 form.pdf');
        const gone = (removedBy: string) => message('', 'eli', at('09:00'), { deletedAt: at('09:01'), removedBy });
        expect(deletedInWords(gone('eli'), names, 'eli')).toBe('You deleted this message.');
        expect(deletedInWords(gone('eli'), names, 'dana')).toBe('This message was deleted.');
        expect(deletedInWords(gone('dana'), names, 'eli')).toBe('Dana deleted this message.');
        expect(deletedInWords(gone('dana'), names, 'dana')).toBe('You deleted Eli’s message.');
        expect(answeredInWords(gone('eli'))).toBe('This message was deleted.');
    });

    it('counts what a message was given, and says who has read and acknowledged it', () => {
        const from = (familyMemberId: string, emoji: string) => ({ familyMemberId, emoji, createdAt: '' });
        const asking = message('a', 'dana', at('09:00'), {
            importance: 'needs_ack',
            reactions: [from('eli', '😂'), from('fay', '👍'), from('eli', '👍')],
            acknowledgements: [{ familyMemberId: 'fay', kind: 'acknowledged', createdAt: '' }, { familyMemberId: 'eli', kind: 'seen', createdAt: '' }],
        });
        expect(reactionsOn(asking, 'fay')).toEqual([{ emoji: '👍', by: ['fay', 'eli'], isMine: true }, { emoji: '😂', by: ['eli'], isMine: false }]);
        const read = { ...thread('group', null, ['dana', 'eli', 'fay']), members: [member('dana'), member('eli', { lastReadAt: at('09:01') }), member('fay', { lastReadAt: at('08:59') }), member('gus', { memberRole: 'watcher' })] };
        expect(receivedBy(asking, read)).toEqual({ read: ['eli'], unread: ['fay', 'gus'], acknowledged: ['fay'], awaited: ['eli'] });
        expect(receivedBy({ ...asking, importance: 'normal' }, read)).toMatchObject({ acknowledged: [], awaited: [] });
    });

    it('tells the addresses in what is said from the rest', () => {
        expect(textParts('See https://example.com/a?b=1, or (www.example.org).')).toEqual([
            { text: 'See ' },
            { text: 'https://example.com/a?b=1', href: 'https://example.com/a?b=1' },
            { text: ', or (' },
            { text: 'www.example.org', href: 'https://www.example.org' },
            { text: ').' },
        ]);
        expect(textParts('Dinner at 6.30')).toEqual([{ text: 'Dinner at 6.30' }]);
        expect(textParts('javascript:alert(1)')).toEqual([{ text: 'javascript:alert(1)' }]);
    });

    it('says who is typing', () => {
        const typing = ['Dana', 'Eli', 'Fay'].map((name) => ({ name }));
        expect([0, 1, 2, 3].map((count) => typingInWords(typing.slice(0, count)))).toEqual(['', 'Dana is typing…', 'Dana and Eli are typing…', 'Dana and 2 others are typing…']);
    });
});

describe('a recording', () => {
    it('is as loud as it was, in as many steps as there is room for', () => {
        expect(loudness([0, 2, -4, 1], 2)).toEqual([0.5, 1]);
        expect(loudness([1, 2], 4)).toEqual([0.5, 0.5, 1, 1]);
        expect(new Set(loudness(null, 5))).toEqual(new Set([0.35]));
        expect(loudness([0, 0], 2)).toEqual([0, 0]);
        expect([playingTime(7.4), playingTime(125), playingTime(null)]).toEqual(['0:07', '2:05', '0:00']);
    });
});
