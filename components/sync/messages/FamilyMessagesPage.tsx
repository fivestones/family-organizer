'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useToast } from '@/components/ui/use-toast';
import { useCurrentMember } from '@/components/sync/session';
import { setWayBack } from '@/components/sync/things/store';
import { ThingPanel } from '@/components/sync/things/ThingPanel';
import { ThingSheet } from '@/components/sync/things/ThingSheet';
import { LATE } from '@/components/sync/Waiting';
import { arrangeThreads, ensureStandingThreads, openThread, threadInWords, useMessageThreads, useUnreadCounts, type FamilyMember, type MessageFilter, type MessageThread, type Pointer, type ThreadMember } from '@/lib/data';
import { cn } from '@/lib/utils';
import { Conversation } from './Conversation';
import { NewMessage } from './NewMessage';
import { NotificationSettings } from './NotificationSettings';
import { useOutbox } from './outbox';
import { usePeople } from './people';
import { hrefOfMessages, placeFrom } from './place';
import { ThreadList } from './ThreadList';
import { useIsWide, useServerNow } from './useServerNow';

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

/** How long a conversation that was linked to, and may only just have been made, is waited for. */
const WAIT_FOR_LINKED_MS = 5_000;

/** Room for the list and a conversation beside each other, and for what a message is about beside those. */
const [ROOM_FOR_TWO, ROOM_FOR_THREE] = [768, 1180];

/** What is open beside the conversation, and the message it was opened from. */
interface Beside {
    pointer: Pointer;
    messageId: string | null;
}

/** The message nearest the middle of what is in view, to come back to where someone was reading. */
function middleMessage(): string | null {
    const list = document.querySelector('[data-testid="messages"]')?.getBoundingClientRect();
    if (!list) return null;
    const middle = (list.top + list.bottom) / 2;
    const off = (element: Element) => {
        const { top, bottom } = element.getBoundingClientRect();
        return Math.abs((top + bottom) / 2 - middle);
    };
    const shown = Array.from(document.querySelectorAll('[data-testid="messages"] [data-testid="message"]')).sort((left, right) => off(left) - off(right));
    return shown[0]?.id.replace(/^message-/, '') ?? null;
}

function Messages({ me }: { me: FamilyMember }) {
    const params = useSearchParams();
    const router = useRouter();
    const linked = placeFrom(params);
    const { toast } = useToast();
    const people = usePeople(me.id);
    const outbox = useOutbox();
    const now = useServerNow();
    const isWide = useIsWide(ROOM_FOR_TWO);
    const hasRoomBeside = useIsWide(ROOM_FOR_THREE);
    const isParent = me.role === 'parent';
    const { data: held, isLoading } = useMessageThreads();
    const { data: unread } = useUnreadCounts();
    const [arriving, setArriving] = useState<MessageThread[]>([]);
    const [openId, setOpenId] = useState<string | null>(linked.threadId);
    // The message to show in it, for whoever came to see one, or came back to it.
    const [goal, setGoal] = useState(linked.messageId ? { messageId: linked.messageId } : null);
    const [beside, setBeside] = useState<Beside | null>(linked.thing && hasRoomBeside ? { pointer: { address: linked.thing, name: '…', within: [] }, messageId: linked.messageId ?? null } : null);
    // What a conversation is narrowed to. It is that one's, and whoever comes back to it finds it so.
    const [filtering, setFiltering] = useState(linked.threadId && linked.filter ? { threadId: linked.threadId, filter: linked.filter } : null);
    const filter = filtering && filtering.threadId === openId ? filtering.filter : null;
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
    const address = hrefOfMessages(linked);
    const written = useRef(address);
    useEffect(() => {
        if (address === written.current) return;
        written.current = address;
        if (linked.threadId) setOpenId(linked.threadId);
        if (linked.messageId) setGoal({ messageId: linked.messageId });
        setFiltering(linked.threadId && linked.filter ? { threadId: linked.threadId, filter: linked.filter } : null);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- the address says all of it
    }, [address]);
    const write = useCallback((href: string) => {
        if (href === written.current) return;
        written.current = href;
        window.history.replaceState(null, '', href);
    }, []);
    const isOnItsWay = useRef(linked.threadId);
    useEffect(() => {
        // The message that was linked to stays in the address until another conversation is opened.
        if (openId === isOnItsWay.current) return;
        isOnItsWay.current = openId;
        write(hrefOfMessages({ threadId: openId, filter }));
        // eslint-disable-next-line react-hooks/exhaustive-deps -- a filter that is changed writes its own
    }, [openId, write]);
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

    const openThing = useCallback((pointer: Pointer, messageId: string | null) => setBeside({ pointer, messageId }), []);
    const filterBy = useCallback(
        (next: MessageFilter | null) => {
            if (!openId) return;
            setFiltering(next && { threadId: openId, filter: next });
            write(hrefOfMessages({ threadId: openId, filter: next }));
        },
        [openId, write]
    );
    const goTo = (threadId: string, messageId: string) => {
        if (open && threadId !== open.id) setWayBack({ memberId: me.id, href: hrefOfMessages({ threadId: open.id, filter }), name: threadInWords(open, people.names, me.id).name, on: '/messages' });
        setGoneId(null);
        setOpenId(threadId);
        setGoal({ messageId });
        if (!hasRoomBeside) setBeside(null);
    };
    // To the page of what is open beside the conversation. This place in it is kept in the address, for the way back.
    const leaveFor = (href: string) => {
        if (!open || !beside) return;
        const here = hrefOfMessages({ threadId: open.id, messageId: beside.messageId ?? middleMessage(), thing: beside.pointer.address, filter });
        write(here);
        setWayBack({ memberId: me.id, href: here, name: threadInWords(open, people.names, me.id).name, on: new URL(href, window.location.href).pathname });
        router.push(href);
    };
    const thing = beside ? { ...beside, toDiscuss: false, onOpenThing: (pointer: Pointer) => setBeside({ pointer, messageId: beside.messageId }), onShow: goTo, onLeave: leaveFor, onClose: () => setBeside(null) } : null;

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
                            setWayBack(null);
                            setGoal(null);
                            setBeside(null);
                            setFiltering(null);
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
                        goal={goal}
                        filter={filter}
                        onFilter={filterBy}
                        onOpenThing={openThing}
                        onBack={() => {
                            setGoal(null);
                            setFiltering(null);
                            setOpenId(null);
                        }}
                        onGone={() => {
                            setGoneId(open.id);
                            setOpenId(null);
                        }}
                    />
                ) : (
                    <p className={cn('m-auto px-8 text-center text-sm text-[#5E5E5E]', LATE)}>{isLoading || openId ? 'Loading your messages…' : 'Choose a conversation, or start a new one.'}</p>
                )}
            </section>
            {thing && open && !isStarting ? (
                hasRoomBeside ? (
                    <aside aria-label="What it is about" className="flex w-[400px] shrink-0 flex-col border-l border-[#E3E3E3]">
                        <ThingPanel key={thing.pointer.address} {...thing} />
                    </aside>
                ) : (
                    <ThingSheet {...thing} />
                )
            ) : null}
            {isInSettings ? <NotificationSettings member={me} attempt={attempt} onClose={() => setInSettings(false)} /> : null}
        </div>
    );
}

/** The family's messages, laid out as Signal lays out a conversation. Each person's own, so it starts over with who is logged in. */
export default function FamilyMessagesPage() {
    const me = useCurrentMember();
    return me ? <Messages key={me.id} me={me} /> : null;
}
