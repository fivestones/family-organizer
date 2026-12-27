// @vitest-environment jsdom

import React from 'react';
import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    threads: [] as any[],
    member: { id: 'kid-a', name: 'Ann', role: 'child' } as any,
    notifications: [] as Array<{ title: string; body?: string; tag?: string }>,
}));

vi.mock('@/lib/data', async () => {
    const actual = await vi.importActual<typeof import('@family-organizer/data')>('@family-organizer/data');
    const result = (data: unknown) => ({ data, isLoading: false, error: undefined });
    return {
        ...actual,
        useMessageThreads: () => result(mocks.threads),
        useFamilyMembers: () =>
            result([
                { id: 'kid-a', name: 'Ann' },
                { id: 'kid-b', name: 'Ben' },
            ]),
        messageServerTime: async () => ({ serverNow: new Date().toISOString() }),
    };
});

vi.mock('@/components/sync/session', () => ({ useCurrentMember: () => mocks.member }));

import { MessageNotificationBridge } from '@/components/sync/messages/MessageNotificationBridge';

// The bridge tells the signed-in person, while the app is open, of a message someone else sent in a thread of theirs.

const thread = (id: string, latestMessageAt: string, more: Record<string, any> = {}) => ({
    id,
    threadType: 'direct',
    title: null,
    latestMessageAt,
    latestMessageAuthorId: 'kid-b',
    latestMessagePreview: 'Want to play?',
    members: [{ familyMemberId: 'kid-a' }, { familyMemberId: 'kid-b' }],
    membership: { familyMemberId: 'kid-a', notificationLevel: 'all' },
    ...more,
});

beforeEach(() => {
    mocks.notifications = [];
    mocks.member = { id: 'kid-a', name: 'Ann', role: 'child' };
    mocks.threads = [];
    class FakeNotification {
        static permission = 'granted';
        constructor(title: string, options?: { body?: string; tag?: string }) {
            mocks.notifications.push({ title, ...options });
        }
    }
    vi.stubGlobal('Notification', FakeNotification);
});
afterEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.clear();
});

describe('message notifications', () => {
    it('come for a new message from someone else, named for its thread, and not for what was there already', () => {
        mocks.threads = [thread('t1', '2026-03-09T12:00:00Z')];
        const view = render(<MessageNotificationBridge />);
        expect(mocks.notifications).toEqual([]);

        mocks.threads = [thread('t1', '2026-03-09T12:05:00Z')];
        view.rerender(<MessageNotificationBridge />);
        expect(mocks.notifications).toEqual([{ title: 'Ben', body: 'Want to play?', tag: 'thread:t1' }]);
    });

    it('do not come for the person\'s own message, for a quieted thread, or for one they are not in', () => {
        mocks.threads = [thread('own', '2026-03-09T12:00:00Z'), thread('muted', '2026-03-09T12:00:00Z'), thread('outside', '2026-03-09T12:00:00Z')];
        const view = render(<MessageNotificationBridge />);
        mocks.threads = [
            thread('own', '2026-03-09T12:05:00Z', { latestMessageAuthorId: 'kid-a' }),
            thread('muted', '2026-03-09T12:05:00Z', { membership: { familyMemberId: 'kid-a', notificationLevel: 'mute' } }),
            thread('outside', '2026-03-09T12:05:00Z', { membership: null }),
        ];
        view.rerender(<MessageNotificationBridge />);
        expect(mocks.notifications).toEqual([]);
    });

    it('do not come when the newest message is removed, and what it said is not kept for the digest', () => {
        const queued = () => JSON.parse(window.localStorage.getItem('family_organizer_message_digest_queue:kid-a') || '[]').map((item: any) => item.body);
        mocks.member = { ...mocks.member, messageDigestMode: 'digest', messageDigestWindowMinutes: 30 };
        mocks.threads = [thread('t1', '2026-03-09T12:00:00Z')];
        const view = render(<MessageNotificationBridge />);
        const now = (at: string, says: string) => {
            mocks.threads = [thread('t1', at, { latestMessagePreview: says })];
            view.rerender(<MessageNotificationBridge />);
        };
        now('2026-03-09T12:05:00Z', 'Want to play?');
        now('2026-03-09T12:06:00Z', 'Something unkind');
        expect(queued()).toEqual(['Want to play?', 'Something unkind']);
        // The second is removed, so the thread shows the one before it again.
        now('2026-03-09T12:05:00Z', 'Want to play?');
        expect(queued()).toEqual(['Want to play?']);
        expect(mocks.notifications).toEqual([]);
        now('2026-03-09T12:07:00Z', 'Outside?');
        expect(queued()).toEqual(['Want to play?', 'Outside?']);
    });

    it('wait for the digest when the person asked for one', () => {
        mocks.member = { ...mocks.member, messageDigestMode: 'digest', messageDigestWindowMinutes: 30 };
        mocks.threads = [thread('t1', '2026-03-09T12:00:00Z')];
        const view = render(<MessageNotificationBridge />);
        mocks.threads = [thread('t1', '2026-03-09T12:05:00Z')];
        view.rerender(<MessageNotificationBridge />);
        expect(mocks.notifications).toEqual([]);
        expect(JSON.parse(window.localStorage.getItem('family_organizer_message_digest_queue:kid-a') || '[]')).toMatchObject([{ threadId: 't1', title: 'Ben', body: 'Want to play?' }]);
    });

    it('come at once for something urgent, in quiet hours and with a digest too', () => {
        mocks.member = { ...mocks.member, messageDigestMode: 'digest', messageDigestWindowMinutes: 30, messageQuietHoursEnabled: true, messageQuietHoursStart: '00:00', messageQuietHoursEnd: '23:59' };
        mocks.threads = [thread('t1', '2026-03-09T12:00:00Z')];
        const view = render(<MessageNotificationBridge />);
        mocks.threads = [thread('t1', '2026-03-09T12:05:00Z', { latestUrgentAt: '2026-03-09T12:05:00Z' })];
        view.rerender(<MessageNotificationBridge />);
        expect(mocks.notifications).toEqual([{ title: 'Urgent: Ben', body: 'Want to play?', tag: 'thread:t1' }]);
        expect(JSON.parse(window.localStorage.getItem('family_organizer_message_digest_queue:kid-a') || '[]')).toEqual([]);
    });
});
