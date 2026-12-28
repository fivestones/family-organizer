import { describe, expect, it } from 'vitest';
import { pointerForNext, seenTogether, seeTogether, type Address, type Message, type Pointer } from '@family-organizer/data';

const NOON = Date.parse('2027-03-10T12:00:00.000Z');
const ago = (minutes: number) => new Date(NOON - minutes * 60_000).toISOString();
const DAY = 24 * 60;

const to = (n: number, name: string): Pointer => ({ address: `task:00000000-0000-4000-8000-${String(n).padStart(12, '0')}` as Address, name, within: [] });
const [LAB, SPELLING, ESSAY] = [to(1, 'Lab report'), to(2, 'Spelling'), to(3, 'Essay')];

const said = (id: string, authorId: string, minutes: number, about: Pointer | null = null, more: Partial<Message> = {}): Message => ({
    id, threadId: 'thread', authorId, body: id, importance: 'normal', isSystem: false, replyToId: null, clientNonce: null, createdAt: ago(minutes), updatedAt: null, editedAt: null, editableUntil: null,
    deletedAt: null, removedBy: null, removedReason: null, about, attachments: [], reactions: [], acknowledgements: [], replyTo: null, ...more,
});

const next = (messages: Message[], more: Partial<Parameters<typeof pointerForNext>[0]> = {}) => {
    const { pointer, offered } = pointerForNext({ messages, replyTo: null, lately: [LAB, SPELLING], only: null, me: 'dana', lastReadAt: null, seenTogether: new Set(), now: NOON, ...more });
    return [pointer?.name ?? null, offered.map(({ name }) => name)];
};

describe('what the next message starts out being about', () => {
    it('is what the message being answered is about, and nothing where that was about nothing', () => {
        const messages = [said('a', 'eli', 60, SPELLING), said('b', 'eli', 1, LAB), said('c', 'eli', 1)];
        expect(next(messages, { replyTo: messages[0] })).toEqual(['Spelling', []]);
        expect(next(messages, { replyTo: messages[2] })).toEqual([null, ['Lab report', 'Spelling']]);
    });

    it('is the one thing a conversation is all about, however long ago that was', () => {
        expect(next([said('a', 'eli', 90 * DAY, LAB)], { only: LAB, lastReadAt: ago(80 * DAY) })).toEqual(['Lab report', []]);
    });

    it('is what the last message was about if it is first seen now, however old it is', () => {
        const messages = [said('hello', 'dana', 9 * DAY), said('question', 'eli', 2 * DAY, LAB)];
        expect(next(messages, { lastReadAt: ago(5 * DAY) })).toEqual(['Lab report', []]);
        expect(next(messages, { lastReadAt: null })).toEqual(['Lab report', []]);
    });

    it('is still that half an hour after it was first seen, and then is only offered', () => {
        const messages = [said('hello', 'dana', 9 * DAY), said('question', 'eli', 2 * DAY, LAB)];
        expect(next(messages, { lastReadAt: ago(29) })).toEqual(['Lab report', []]);
        expect(next(messages, { lastReadAt: ago(31) })).toEqual([null, ['Lab report', 'Spelling']]);
        expect(next(messages, { lastReadAt: ago(DAY) })).toEqual([null, ['Lab report', 'Spelling']]);
    });

    it('goes on with what someone wrote about themselves a moment ago', () => {
        expect(next([said('a', 'eli', 40, SPELLING), said('b', 'dana', 10, LAB)], { lastReadAt: ago(35) })).toEqual(['Lab report', []]);
        expect(next([said('b', 'dana', 45, LAB)], { lastReadAt: ago(45) })).toEqual([null, ['Lab report', 'Spelling']]);
        // With the pointer taken off the last one, the next has none either.
        expect(next([said('a', 'dana', 3, LAB), said('b', 'dana', 1)])).toEqual([null, ['Lab report', 'Spelling']]);
    });

    it('does not choose between several things asked about while away, and offers every one', () => {
        const messages = [said('old', 'dana', 600), said('a', 'eli', 90, LAB), said('b', 'eli', 80, ESSAY), said('c', 'eli', 70, SPELLING), said('d', 'eli', 65, ESSAY)];
        expect(next(messages, { lastReadAt: ago(300) })).toEqual([null, ['Essay', 'Spelling', 'Lab report']]);
        // Read a moment ago, they are still the ones being answered.
        const seen = { lastReadAt: ago(1), seenTogether: new Set(['a', 'b', 'c', 'd']) };
        expect(next(messages, seen)).toEqual([null, ['Essay', 'Spelling', 'Lab report']]);
        // Once one has been, it goes on with that.
        expect(next([...messages, said('answer', 'dana', 0, SPELLING)], seen)).toEqual(['Spelling', []]);
        // Several messages about one thing are about one thing.
        expect(next([said('a', 'eli', 90, LAB), said('b', 'eli', 80, LAB)])).toEqual(['Lab report', []]);
    });

    it('passes over what was deleted and what only says what was done', () => {
        const messages = [said('a', 'eli', 5, LAB), said('gone', 'eli', 4, null, { deletedAt: ago(3) }), said('added Fay', 'eli', 2, null, { isSystem: true })];
        expect(next(messages)).toEqual(['Lab report', []]);
        expect(next([], { lately: [] })).toEqual([null, []]);
    });
});

it('remembers what was first seen together, for each person in each conversation', () => {
    const messages = [said('mine', 'dana', 9), said('old', 'eli', 8), said('a', 'eli', 3), said('b', 'eli', 2), said('done', 'eli', 1, null, { isSystem: true })];
    seeTogether('dana', 'thread', messages, ago(5));
    expect(Array.from(seenTogether('dana', 'thread'))).toEqual(['a', 'b']);
    // Nothing new leaves it as it was.
    seeTogether('dana', 'thread', messages, ago(0));
    expect(Array.from(seenTogether('dana', 'thread'))).toEqual(['a', 'b']);
    expect([seenTogether('eli', 'thread').size, seenTogether('dana', 'another').size]).toEqual([0, 0]);
});
