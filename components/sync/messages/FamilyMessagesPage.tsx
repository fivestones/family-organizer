'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useToast } from '@/components/ui/use-toast';
import { useCurrentMember } from '@/components/sync/session';
import { LATE } from '@/components/sync/Waiting';
import { arrangeThreads, ensureStandingThreads, messageServerTime, openThread, useMessageThreads, useUnreadCounts, type FamilyMember, type MessageThread, type ThreadMember } from '@/lib/data';
import { createMessageServerTimeAnchor, getMessageServerNowMs, type MessageServerTimeAnchor } from '@/lib/message-server-time';
import { cn } from '@/lib/utils';
import { Conversation } from './Conversation';
import { NewMessage } from './NewMessage';
import { NotificationSettings } from './NotificationSettings';
import { useOutbox } from './outbox';
import { usePeople } from './people';
import { ThreadList } from './ThreadList';

/** A thread the server has just made, shown until it arrives by sync. */
function arrivingThread(id: string, threadType: MessageThread['threadType'], title: string | null, memberIds: string[]): MessageThread {
    const now = new Date().toISOString();
    const members: ThreadMember[] = memberIds.map((familyMemberId) => ({
        threadId: id,
        familyMemberId,
        memberRole: 'member',
        notificationLevel: 'all',
        isArchived: false,
        pinnedAt: null,
        joinedAt: now,
        lastReadAt: null,
        lastReadMessageId: null,
    }));
    return {
        id,
        threadType,
        visibility: null,
        threadKey: null,
        title,
        linkedDomain: null,
        linkedEntityId: null,
        isClosed: false,
        createdBy: memberIds[0] ?? null,
        latestMessageAt: null,
        latestMessageAuthorId: null,
        latestMessagePreview: null,
        latestIsEvent: false,
        latestUrgentAt: null,
        createdAt: now,
        updatedAt: now,
        members,
        membership: members[0] ?? null,
    };
}

const CLOCK_MS = 15_000;
const ASK_THE_TIME_MS = 5 * 60_000;
/** How long a conversation that was linked to, and may only just have been made, is waited for. */
const WAIT_FOR_LINKED_MS = 5_000;

/** The server's clock, to the nearest few seconds. It says how long ago a message was, and whether it may still be changed. */
function useServerNow(): number {
    const [anchor, setAnchor] = useState<MessageServerTimeAnchor | null>(null);
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        let isHere = true;
        const ask = () =>
            void messageServerTime()
                .then(({ serverNow }) => isHere && setAnchor(createMessageServerTimeAnchor(serverNow)))
                .catch((error) => console.error('Unable to ask the server the time', error));
        ask();
        const timer = window.setInterval(ask, ASK_THE_TIME_MS);
        return () => {
            isHere = false;
            window.clearInterval(timer);
        };
    }, []);
    useEffect(() => {
        const tick = () => setNow(getMessageServerNowMs(anchor));
        tick();
        const timer = window.setInterval(tick, CLOCK_MS);
        return () => window.clearInterval(timer);
    }, [anchor]);
    return now;
}

/** Whether there is room for the list and a conversation beside each other. */
function useIsWide(): boolean {
    const [isWide, setWide] = useState(() => window.matchMedia('(min-width: 768px)').matches);
    useEffect(() => {
        const room = window.matchMedia('(min-width: 768px)');
        const look = () => setWide(room.matches);
        room.addEventListener('change', look);
        return () => room.removeEventListener('change', look);
    }, []);
    return isWide;
}

function Messages({ me }: { me: FamilyMember }) {
    const linked = useSearchParams()!.get('threadId');
    const { toast } = useToast();
    const people = usePeople(me.id);
    const outbox = useOutbox();
    const now = useServerNow();
    const isWide = useIsWide();
    const isParent = me.role === 'parent';
    const { data: held, isLoading } = useMessageThreads();
    const { data: unread } = useUnreadCounts();
    const [arriving, setArriving] = useState<MessageThread[]>([]);
    const [openId, setOpenId] = useState<string | null>(linked);
    // Just put away, which the threads themselves say a moment later.
    const [goneId, setGoneId] = useState<string | null>(null);
    const [isOverseeing, setOverseeing] = useState(false);
    const [isStarting, setStarting] = useState(false);
    const [isInSettings, setInSettings] = useState(false);

    const threads = useMemo(() => [...held, ...arriving.filter(({ id }) => !held.some((thread) => thread.id === id))], [arriving, held]);
    const open = threads.find(({ id }) => id === openId) ?? null;

    useEffect(() => {
        void ensureStandingThreads().catch((error) => console.error('Unable to make sure of the family’s thread', error));
    }, []);

    // A link to a conversation opens it, and the address follows whichever is open.
    const written = useRef(linked);
    useEffect(() => {
        if (linked && linked !== written.current) setOpenId(linked);
        written.current = linked;
    }, [linked]);
    useEffect(() => {
        if (openId === written.current) return;
        written.current = openId;
        window.history.replaceState(null, '', openId ? `/messages?threadId=${encodeURIComponent(openId)}` : '/messages');
    }, [openId]);
    // Beside the list there is always one open: the one at its top, when nobody chose. Where it takes the whole page, a
    // conversation is opened only by whoever wants to read it. One that was linked to may still be on its way here.
    useEffect(() => {
        if (!isWide || isLoading || open) return undefined;
        const timer = setTimeout(() => {
            const { pinned, chats } = arrangeThreads(threads.filter(({ id }) => id !== goneId), { names: people.names, me: me.id, unread });
            setOpenId((pinned[0] ?? chats[0])?.id ?? null);
        }, openId ? WAIT_FOR_LINKED_MS : 0);
        return () => clearTimeout(timer);
    }, [goneId, isLoading, isWide, me.id, open, openId, people.names, threads, unread]);

    const attempt = useCallback(
        async (what: string, change: () => Promise<unknown>) => {
            try {
                await change();
                return true;
            } catch (error) {
                toast({ title: what, description: (error instanceof Error && error.message) || 'Please try again.', variant: 'destructive' });
                return false;
            }
        },
        [toast]
    );

    const start = async (to: string[], name: string) => {
        const threadType = to.length > 1 ? 'group' : 'direct';
        await attempt('Unable to start the conversation', async () => {
            const id = await openThread({ threadType, participantIds: to, ...(name ? { title: name } : {}) });
            // Shown at once. The thread itself arrives by sync a moment later.
            setArriving((some) => [...some.filter((thread) => thread.id !== id), arrivingThread(id, threadType, name || null, [me.id, ...to])]);
            setOpenId(id);
            setStarting(false);
        });
    };

    return (
        <div className="flex h-full bg-white">
            <aside className={cn('flex w-full shrink-0 flex-col bg-[#F6F6F6] md:w-[320px] md:border-r md:border-[#E3E3E3] lg:w-[360px]', open && !isStarting && 'max-md:hidden')}>
                {isStarting ? (
                    <NewMessage people={people} onStart={start} onClose={() => setStarting(false)} />
                ) : (
                    <ThreadList
                        threads={threads}
                        unread={unread}
                        people={people}
                        now={now}
                        openId={openId}
                        isParent={isParent}
                        isOverseeing={isOverseeing}
                        onOversee={setOverseeing}
                        onOpen={(id) => {
                            setGoneId(null);
                            setOpenId(id);
                        }}
                        onNew={() => setStarting(true)}
                        onSettings={() => setInSettings(true)}
                    />
                )}
            </aside>
            <section aria-label="Conversation" className={cn('flex min-w-0 flex-1 flex-col', (!open || isStarting) && 'max-md:hidden')}>
                {open ? (
                    <Conversation
                        key={open.id}
                        thread={open}
                        unread={unread.get(open.id) ?? 0}
                        people={people}
                        isParent={isParent}
                        outbox={outbox}
                        now={now}
                        attempt={attempt}
                        onBack={() => setOpenId(null)}
                        onGone={() => {
                            setGoneId(open.id);
                            setOpenId(null);
                        }}
                    />
                ) : (
                    <p className={cn('m-auto px-8 text-center text-sm text-[#5E5E5E]', LATE)}>{isLoading || openId ? 'Loading your messages…' : 'Choose a conversation, or start a new one.'}</p>
                )}
            </section>
            {isInSettings ? <NotificationSettings member={me} attempt={attempt} onClose={() => setInSettings(false)} /> : null}
        </div>
    );
}

/** The family's messages, laid out as Signal lays out a conversation. Each person's own, so it starts over with who is logged in. */
export default function FamilyMessagesPage() {
    const me = useCurrentMember();
    return me ? <Messages key={me.id} me={me} /> : null;
}
