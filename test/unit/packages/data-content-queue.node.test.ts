import { describe, expect, it } from 'vitest';
import { contentQueueAdvance, type ContentQueueItem } from '@family-organizer/data';

// How a content queue moves on: the old helper's behaviour, over the data layer's own items.

const NOW = new Date('2026-03-09T12:00:00.000Z');
const HOUR = 3_600_000;
const item = (id: string, sortOrder: number, more: Partial<ContentQueueItem> = {}): ContentQueueItem => ({
    id,
    categoryId: 'verses',
    title: id,
    richTextContent: null,
    linkUrl: null,
    status: 'queued',
    sortOrder,
    durationMs: null,
    liveAt: null,
    liveUntil: null,
    archivedAt: null,
    createdBy: null,
    createdAt: '2026-03-01T00:00:00.000Z',
    updatedAt: '2026-03-01T00:00:00.000Z',
    attachments: [],
    ...more,
});
const weekly = { defaultDurationMs: 168 * HOUR, loopWhenEmpty: false };

describe('a content queue moving on', () => {
    it('leaves what is showing while it has time', () => {
        expect(contentQueueAdvance(weekly, [item('a', 1, { status: 'live', liveUntil: '2026-03-10T00:00:00.000Z' }), item('b', 2)], NOW)).toEqual([]);
    });

    it('puts away what is showing when its time is up, and shows the first waiting for its own length or the queue\'s', () => {
        const items = [item('a', 1, { status: 'live', liveUntil: '2026-03-09T11:00:00.000Z' }), item('c', 3), item('b', 2, { durationMs: 2 * HOUR })];
        expect(contentQueueAdvance(weekly, items, NOW)).toEqual([
            { id: 'a', status: 'archived', archivedAt: NOW.toISOString() },
            { id: 'b', status: 'live', liveAt: NOW.toISOString(), liveUntil: '2026-03-09T14:00:00.000Z' },
        ]);
        expect(contentQueueAdvance(weekly, [item('c', 3)], NOW)).toEqual([{ id: 'c', status: 'live', liveAt: NOW.toISOString(), liveUntil: '2026-03-16T12:00:00.000Z' }]);
    });

    it('moves on at once when forced, at the moment it is asked', () => {
        const items = [item('a', 1, { status: 'live', liveUntil: '2026-03-20T00:00:00.000Z' }), item('b', 2)];
        expect(contentQueueAdvance(weekly, items, NOW, true).map((change) => [change.id, change.status, change.liveAt ?? change.archivedAt])).toEqual([
            ['a', 'archived', NOW.toISOString()],
            ['b', 'live', NOW.toISOString()],
        ]);
    });

    it('starts again from the first when it loops and nothing is waiting, but not with what it just put away', () => {
        const items = [item('a', 1, { status: 'archived' }), item('b', 2, { status: 'live', liveUntil: '2026-03-09T11:00:00.000Z' }), item('c', 3, { status: 'archived' })];
        expect(contentQueueAdvance({ ...weekly, loopWhenEmpty: true }, items, NOW)).toEqual([
            { id: 'b', status: 'archived', archivedAt: NOW.toISOString() },
            { id: 'a', status: 'live', liveAt: NOW.toISOString(), liveUntil: '2026-03-16T12:00:00.000Z', archivedAt: null },
            { id: 'c', status: 'queued', liveAt: null, liveUntil: null, archivedAt: null },
        ]);
        expect(contentQueueAdvance(weekly, items, NOW)).toEqual([{ id: 'b', status: 'archived', archivedAt: NOW.toISOString() }]);
    });
});
