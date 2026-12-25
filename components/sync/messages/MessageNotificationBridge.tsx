'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useCurrentMember } from '@/components/sync/session';
import { messageServerTime, useFamilyMembers, useMessageThreads } from '@/lib/data';
import {
    nextDigestAt,
    normalizeDigestMode,
    normalizeDigestWindowMinutes,
    shouldQueueDigest,
    type MessageNotificationPreferences,
} from '@/lib/message-notification-preferences';
import { createMessageServerTimeAnchor, getMessageServerNowMs, getMonotonicNowMs, type MessageServerTimeAnchor } from '@/lib/message-server-time';
import { getThreadDisplayName } from '@/lib/message-thread-display';

type DigestItem = {
    threadId: string;
    title: string;
    body: string;
    dueAt: string;
    occurredAt: string;
};

function queueKey(memberId: string) {
    return `family_organizer_message_digest_queue:${memberId}`;
}

function readQueue(memberId: string): DigestItem[] {
    try {
        const raw = window.localStorage.getItem(queueKey(memberId));
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function writeQueue(memberId: string, queue: DigestItem[]) {
    try {
        window.localStorage.setItem(queueKey(memberId), JSON.stringify(queue));
    } catch {
        // best effort
    }
}

function summarizeDigest(queue: DigestItem[]) {
    const titles = Array.from(new Set(queue.map((item) => item.title).filter(Boolean)));
    if (queue.length === 1) {
        return queue[0].body || `New message in ${queue[0].title}`;
    }
    if (titles.length === 1) {
        return `${queue.length} new messages in ${titles[0]}`;
    }
    const preview = titles.slice(0, 3).join(', ');
    return `${queue.length} new messages across ${titles.length} threads: ${preview}`;
}

function showBrowserNotification(title: string, body: string, tag: string) {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (window.Notification.permission !== 'granted') return;
    new window.Notification(title, {
        body,
        tag,
    });
}

export function MessageNotificationBridge() {
    const currentUser = useCurrentMember();
    const seenThreadActivityRef = useRef<Record<string, string>>({});
    const [serverNowAnchor, setServerNowAnchor] = useState<MessageServerTimeAnchor | null>(null);

    const threadsQuery = useMessageThreads({ enabled: Boolean(currentUser) });
    const { data: familyMembers } = useFamilyMembers();
    const familyMemberNamesById = useMemo(() => new Map(familyMembers.map((member) => [member.id, member.name || 'Unknown'])), [familyMembers]);

    // The threads the person is in and has not quieted, each with its latest message.
    const threads = useMemo(
        () =>
            threadsQuery.data
                .filter((thread) => thread.membership && thread.membership.notificationLevel !== 'mute')
                .map((thread) => ({
                    id: thread.id,
                    latestMessageAt: thread.latestMessageAt || '',
                    latestMessageAuthorId: thread.latestMessageAuthorId,
                    latestMessagePreview: thread.latestMessagePreview || '',
                    title: getThreadDisplayName(thread, familyMemberNamesById, currentUser?.id),
                    membership: thread.membership,
                })),
        [currentUser?.id, familyMemberNamesById, threadsQuery.data]
    );

    const prefs = currentUser || ({} as MessageNotificationPreferences & { id?: string | null });

    useEffect(() => {
        if (!currentUser?.id) {
            setServerNowAnchor(null);
            return;
        }

        let cancelled = false;

        const syncServerNow = async () => {
            try {
                const response = await messageServerTime();
                const nextAnchor = createMessageServerTimeAnchor(response?.serverNow);
                if (!cancelled && nextAnchor) {
                    setServerNowAnchor(nextAnchor);
                }
            } catch (error) {
                console.error('Unable to sync message server time for notifications', error);
            }
        };

        void syncServerNow();
        const intervalId = window.setInterval(() => {
            void syncServerNow();
        }, 5 * 60 * 1000);

        return () => {
            cancelled = true;
            window.clearInterval(intervalId);
        };
    }, [currentUser?.id]);

    useEffect(() => {
        if (!currentUser?.id) return;
        const intervalId = window.setInterval(() => {
            const queue = readQueue(currentUser.id);
            if (!queue.length) return;
            const nowMs = getMessageServerNowMs(serverNowAnchor, getMonotonicNowMs());
            const due = queue.filter((item) => new Date(item.dueAt).getTime() <= nowMs);
            if (!due.length) return;
            const remaining = queue.filter((item) => new Date(item.dueAt).getTime() > nowMs);
            writeQueue(currentUser.id, remaining);
            showBrowserNotification('Family message digest', summarizeDigest(due), `digest:${currentUser.id}`);
        }, 30_000);

        return () => {
            window.clearInterval(intervalId);
        };
    }, [currentUser?.id, serverNowAnchor]);

    useEffect(() => {
        if (!currentUser?.id) return;

        const digestMode = normalizeDigestMode(prefs.messageDigestMode);
        const digestWindowMinutes = normalizeDigestWindowMinutes(prefs.messageDigestWindowMinutes);

        for (const thread of threads) {
            const latestMessageAt = thread.latestMessageAt || '';
            if (!latestMessageAt) continue;

            const previousLatest = seenThreadActivityRef.current[thread.id];
            seenThreadActivityRef.current[thread.id] = latestMessageAt;

            if (!previousLatest) continue;
            if (latestMessageAt === previousLatest) continue;
            if (latestMessageAt < previousLatest) {
                // The newest message was removed, which is not news. Nor is what it said still to be shown in a digest.
                const queue = readQueue(currentUser.id);
                const standing = queue.filter((item) => item.threadId !== thread.id || item.occurredAt <= latestMessageAt);
                if (standing.length < queue.length) writeQueue(currentUser.id, standing);
                continue;
            }
            if (thread.latestMessageAuthorId === currentUser.id) continue;

            const body = thread.latestMessagePreview || 'New message';
            const title = thread.title || 'Family message';
            const now = new Date(getMessageServerNowMs(serverNowAnchor, getMonotonicNowMs()));

            if (shouldQueueDigest(prefs, now) || digestMode === 'digest') {
                const queue = readQueue(currentUser.id);
                const dueAt = nextDigestAt(
                    {
                        ...prefs,
                        messageDigestMode: digestMode,
                        messageDigestWindowMinutes: digestWindowMinutes,
                    },
                    now
                );
                queue.push({
                    threadId: thread.id,
                    title,
                    body,
                    dueAt: dueAt.toISOString(),
                    occurredAt: latestMessageAt,
                });
                writeQueue(currentUser.id, queue);
                continue;
            }

            showBrowserNotification(title, body, `thread:${thread.id}`);
        }
    }, [
        currentUser?.id,
        prefs.messageDigestMode,
        prefs.messageDigestWindowMinutes,
        prefs.messageQuietHoursEnabled,
        prefs.messageQuietHoursEnd,
        prefs.messageQuietHoursStart,
        serverNowAnchor,
        threads,
    ]);

    return null;
}
