import { describe, expect, it } from 'vitest';
import { digestText, stillStanding, whatIsNew, type HeldNotice, type ThreadActivity } from '@/lib/message-notices';

const thread = (id: string, latestMessageAt: string, latestMessageAuthorId = 'ben'): ThreadActivity => ({ id, title: id, latestMessageAt, latestMessageAuthorId, latestMessagePreview: 'Hello' });
const held = (threadId: string, occurredAt: string, more: Partial<HeldNotice> = {}): HeldNotice => ({ threadId, title: threadId, body: 'Hello', dueAt: '2027-03-10T13:00:00.000Z', occurredAt, ...more });
const [EARLY, LATE] = ['2027-03-10T12:00:00.000Z', '2027-03-10T12:05:00.000Z'];

describe('what is new in the threads someone is in', () => {
    it('is a message from someone else since the last look, and nothing on the first', () => {
        const seen = {};
        expect(whatIsNew(seen, [thread('den', EARLY)], 'ann')).toEqual({ arrived: [], takenBack: [] });
        expect(whatIsNew(seen, [thread('den', EARLY)], 'ann').arrived).toEqual([]);
        expect(whatIsNew(seen, [thread('den', LATE)], 'ann').arrived).toEqual([{ ...thread('den', LATE), isUrgent: false }]);
        expect(whatIsNew(seen, [thread('den', LATE)], 'ann').arrived).toEqual([]);
    });

    it('is the first message in a thread that stood empty', () => {
        const seen = {};
        whatIsNew(seen, [thread('den', '')], 'ann');
        expect(whatIsNew(seen, [thread('den', EARLY)], 'ann').arrived).toHaveLength(1);
    });

    it('is urgent when anything said since the last look was', () => {
        const seen = {};
        whatIsNew(seen, [{ ...thread('den', EARLY), latestUrgentAt: EARLY }, thread('yard', EARLY)], 'ann');
        // Not the newest by the time this device looked.
        const between = '2027-03-10T12:03:00.000Z';
        expect(whatIsNew(seen, [{ ...thread('den', LATE), latestUrgentAt: EARLY }, { ...thread('yard', LATE), latestUrgentAt: between }], 'ann').arrived.map(({ id, isUrgent }) => [id, isUrgent])).toEqual([['den', false], ['yard', true]]);
    });

    it('is not something done to a thread', () => {
        const seen = {};
        whatIsNew(seen, [thread('den', EARLY)], 'ann');
        expect(whatIsNew(seen, [{ ...thread('den', LATE), latestIsEvent: true }], 'ann')).toEqual({ arrived: [], takenBack: [] });
    });

    it('is not their own message, nor one that was removed', () => {
        const seen = {};
        whatIsNew(seen, [thread('den', EARLY), thread('yard', LATE)], 'ann');
        expect(whatIsNew(seen, [thread('den', LATE, 'ann'), thread('yard', EARLY)], 'ann')).toEqual({ arrived: [], takenBack: [thread('yard', EARLY)] });
    });
});

it('no longer tells what a removed message said', () => {
    const kept = [held('den', EARLY), held('den', LATE), held('yard', LATE)];
    expect(stillStanding(kept, [thread('den', EARLY)])).toEqual([kept[0], kept[2]]);
    expect(stillStanding(kept, [])).toEqual(kept);
});

it('tells several messages as one', () => {
    expect(digestText([held('den', EARLY)])).toBe('Hello');
    expect(digestText([held('den', EARLY, { body: '' })])).toBe('New message in den');
    expect(digestText([held('den', EARLY), held('den', LATE)])).toBe('2 new messages in den');
    expect(digestText([held('den', EARLY), held('yard', LATE)])).toBe('2 new messages across 2 threads: den, yard');
});
