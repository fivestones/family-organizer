'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Archive, ArchiveRestore, ArrowLeft, Bell, BellOff, ChevronDown, Eye, EyeOff, ListFilter, Loader2, MoreHorizontal, Pin, PinOff, Search, Shield, Users, X } from 'lucide-react';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import {
    acknowledgeMessage,
    applyFilter,
    conversationRows,
    distanceTo,
    editMessage,
    filterOn,
    isNarrowed,
    labeledMessages,
    markThreadRead,
    passes,
    peopleIn,
    pointMessage,
    removeMessage,
    seeTogether,
    stopWatchingThread,
    threadInWords,
    toggleReaction,
    typingInWords,
    updateThreadPreferences,
    useMessageFilter,
    useMessages,
    useThreadMessages,
    useThings,
    useThreadPresence,
    wallClock,
    watchThread,
    type ConversationRow,
    type MessageFilter,
    type MessageThread,
    type Pointer,
    type ShownMessage,
} from '@/lib/data';
import { ThingPicker } from '@/components/sync/things/ThingPicker';
import { WayBackButton } from '@/components/sync/things/WayBack';
import { cn } from '@/lib/utils';
import { FilterBar, FilterPanel } from './Filter';
import { MessageBox, type Answering } from './MessageBox';
import { MessageBubble, type BubbleActions } from './MessageBubble';
import { MessageDetails } from './MessageDetails';
import type { Outbox } from './outbox';
import { ThreadFace, type People } from './people';
import { ThreadPeople } from './ThreadPeople';

const PAGE = 100;
/** How much is read around a message that is far back. */
const AROUND = 30;
/** How far back a search in the thread looks. */
const SEARCHED = 1000;
/** How long a message that was gone to stands out. */
const POINTED_OUT_MS = 1500;

const NO_IDS: string[] = [];

/** Whether whoever is reading has this window in front of them: what comes in while they do not is still unread. */
function useIsLookedAt(): boolean {
    const [isLookedAt, setLookedAt] = useState(true);
    useEffect(() => {
        const look = () => setLookedAt(document.visibilityState === 'visible' && document.hasFocus());
        look();
        window.addEventListener('focus', look);
        window.addEventListener('blur', look);
        document.addEventListener('visibilitychange', look);
        return () => {
            window.removeEventListener('focus', look);
            window.removeEventListener('blur', look);
            document.removeEventListener('visibilitychange', look);
        };
    }, []);
    return isLookedAt;
}

interface ConversationProps {
    thread: MessageThread;
    unread: number;
    people: People;
    isParent: boolean;
    outbox: Outbox;
    now: number;
    /** Tries something of the server, and says so when it cannot be done. */
    attempt: (what: string, change: () => Promise<unknown>) => Promise<boolean>;
    /** A message to show, for whoever came here to see it. A new object each time. */
    goal: { messageId: string } | null;
    /** What it is narrowed to, which its owner keeps for the way back. */
    filter: MessageFilter | null;
    onFilter: (filter: MessageFilter | null) => void;
    /** Opens what a message is about beside the conversation. */
    onOpenThing: (pointer: Pointer, messageId: string | null) => void;
    /** Back to the list, where there is only room for one of the two. */
    onBack: () => void;
    /** It was put away, or left. */
    onGone: () => void;
}

export function Conversation({ thread, unread, people, isParent, outbox, now, attempt, goal, filter, onFilter, onOpenThing, onBack, onGone }: ConversationProps) {
    const { me } = people;
    const [limit, setLimit] = useState(PAGE);
    const [matchLimit, setMatchLimit] = useState(PAGE);
    const [isFilterOpen, setFilterOpen] = useState(false);
    /** The match being looked at in the conversation. */
    const [matchId, setMatchId] = useState<string | null>(null);
    const [search, setSearch] = useState<string | null>(null);
    const [answering, setAnswering] = useState<Answering | null>(null);
    const [editing, setEditing] = useState<ShownMessage | null>(null);
    const [removing, setRemoving] = useState<ShownMessage | null>(null);
    /** The sent message whose thing is being chosen. */
    const [pointing, setPointing] = useState<ShownMessage | null>(null);
    const [detailsOf, setDetailsOf] = useState<string | null>(null);
    const [isShowingPeople, setShowingPeople] = useState(false);
    const [goingTo, setGoingTo] = useState<string | null>(goal?.messageId ?? null);
    const [pointedOut, setPointedOut] = useState<string | null>(null);
    const [isAway, setAway] = useState(false);
    const list = useRef<HTMLDivElement>(null);
    const isLookedAt = useIsLookedAt();

    const { data, isLoading, error } = useThreadMessages(thread.id, limit);
    // The read may still hold the thread that was open before this one.
    const held = useMemo(() => data.filter(({ threadId }) => threadId === thread.id), [data, thread.id]);
    const waiting = useMemo(() => outbox.waitingIn(thread.id, held), [held, outbox, thread.id]);
    const filtered = useMessageFilter(thread.id, filter);
    // The matches are read by themselves, however far apart they are.
    const isAlone = filter !== null && filter.isAlone && isNarrowed(filter);
    const matchIds = useMemo(() => (isAlone ? filtered.ids.slice(-matchLimit) : NO_IDS), [filtered.ids, isAlone, matchLimit]);
    const { data: matches } = useMessages(matchIds);
    const hasMore = isAlone ? filtered.ids.length > matchLimit : data.length >= limit;
    const shown = useMemo<ShownMessage[]>(() => {
        if (!filter || !isAlone) return [...held, ...waiting];
        const areMatches = new Set(matchIds);
        return [...matches.filter(({ id }) => areMatches.has(id)), ...waiting.filter((message) => passes(filtered.outline, filter, message))];
    }, [filter, filtered.outline, held, isAlone, matchIds, matches, waiting]);
    const wanted = search?.trim().toLowerCase() ?? '';
    const found = useMemo(() => (wanted ? shown.filter(({ body, authorId }) => `${body} ${people.names.get(authorId ?? '') ?? ''}`.toLowerCase().includes(wanted)) : shown), [people.names, shown, wanted]);
    const labeled = useMemo(() => labeledMessages(found), [found]);
    const thingOf = useThings(useMemo(() => found.flatMap(({ about }) => about ?? []), [found]));
    const today = wallClock(new Date(now)).day;
    // By the day, each under its name, which stays at the top while its messages go by.
    const days = useMemo(() => {
        const each: Array<{ key: string; name: string; rows: Array<Exclude<ConversationRow<ShownMessage>, { type: 'day' }>> }> = [];
        for (const row of conversationRows(found, { today })) {
            if (row.type === 'day') each.push({ key: row.key, name: row.name, rows: [] });
            else each[each.length - 1].rows.push(row);
        }
        return each;
    }, [found, today]);
    const details = detailsOf ? held.find(({ id }) => id === detailsOf) : undefined;

    const words = useMemo(() => threadInWords(thread, people.names, me), [me, people.names, thread]);
    const { membership } = thread;
    const isGroup = words.others.length > 1 || words.isOverseen;
    const isMuted = membership?.notificationLevel === 'mute';
    const presence = useThreadPresence(thread.id, people.photoOf(me) ?? '');
    const here = presence.peers.map(({ familyMemberId }) => people.called(familyMemberId));
    const typing = typingInWords(presence.typing);
    const under = typing || (here.length === 0 ? words.people : isGroup ? `Here now: ${here.join(', ')}` : 'Here now');

    const newest = held[held.length - 1]?.id;
    useEffect(() => {
        // What the filter leaves out has not been seen.
        if (!newest || !membership || unread === 0 || !isLookedAt || isAlone) return;
        seeTogether(me, thread.id, held, membership.lastReadAt);
        void markThreadRead(thread.id, newest).catch((reason) => console.error('Unable to mark the thread as read', reason));
        // eslint-disable-next-line react-hooks/exhaustive-deps -- Once for what is new, and not again as the answer comes back.
    }, [isAlone, isLookedAt, newest, thread.id, unread > 0]);

    const toNewest = useCallback((behavior: ScrollBehavior = 'smooth') => list.current?.scrollTo({ top: 0, behavior }), []);
    useEffect(() => {
        if (!goal) return;
        setSearch(null);
        setGoingTo(goal.messageId);
    }, [goal]);
    useEffect(() => {
        if (!goingTo) return undefined;
        const place = document.getElementById(`message-${goingTo}`);
        if (place) {
            place.scrollIntoView({ block: 'center', behavior: 'smooth' });
            setPointedOut(goingTo);
            setGoingTo(null);
            return undefined;
        }
        if (filter && isAlone) {
            const back = filtered.ids.length - filtered.ids.indexOf(goingTo);
            if (filtered.isLoading) return undefined;
            // It is not one of those, so it is shown where it was said.
            if (back > filtered.ids.length) onFilter({ ...filter, isAlone: false });
            else setMatchLimit((current) => Math.max(current, back + AROUND));
            return undefined;
        }
        // It may be further back than what has been read so far.
        let isWanted = true;
        void distanceTo(thread.id, goingTo).then((distance) => isWanted && distance !== null && setLimit((current) => Math.max(current, distance + AROUND)));
        return () => {
            isWanted = false;
        };
    }, [days, filter, filtered.ids, filtered.isLoading, goingTo, isAlone, onFilter, thread.id]);
    useEffect(() => {
        if (!pointedOut) return undefined;
        const timer = setTimeout(() => setPointedOut(null), POINTED_OUT_MS);
        return () => clearTimeout(timer);
    }, [pointedOut]);

    const changeFilter = (next: MessageFilter | null) => {
        onFilter(next);
        setMatchLimit(PAGE);
        if (!next) setFilterOpen(false);
        if (!next || !isNarrowed(next) || next.isAlone) return;
        // In the conversation, the one that was being looked at if it still matches, and otherwise the latest.
        const { ids } = applyFilter(filtered.outline, next);
        const at = matchId && ids.includes(matchId) ? matchId : ids[ids.length - 1] ?? null;
        setMatchId(at);
        setGoingTo(at);
    };
    const isStepping = filter !== null && isNarrowed(filter) && !filter.isAlone;
    const place = isStepping && matchId ? filtered.ids.indexOf(matchId) + 1 : 0;
    const step = (by: -1 | 1) => {
        const next = filtered.ids[place === 0 ? filtered.ids.length - 1 : place - 1 + by];
        if (!next) return;
        setMatchId(next);
        setGoingTo(next);
    };

    const actions = useMemo<BubbleActions>(
        () => ({
            reply: (message) => {
                setEditing(null);
                setAnswering({ message });
            },
            edit: setEditing,
            remove: setRemoving,
            point: setPointing,
            openThing: ({ id, about }) => about && onOpenThing(about, id),
            filter: ({ id, about }) => {
                if (!about) return;
                setSearch(null);
                setMatchId(id);
                setMatchLimit(PAGE);
                onFilter(filterOn(about.address));
                setFilterOpen(true);
            },
            details: ({ id }) => setDetailsOf(id),
            react: ({ id }, emoji) => void attempt('Unable to react', () => toggleReaction(id, emoji)),
            acknowledge: ({ id }) => void attempt('Unable to acknowledge the message', () => acknowledgeMessage(id, 'acknowledged')),
            goTo: (id) => {
                setSearch(null);
                setGoingTo(id);
            },
            tryAgain: ({ id }) => outbox.tryAgain(id),
            discard: ({ id }) => outbox.discard(id),
        }),
        [attempt, onFilter, onOpenThing, outbox]
    );

    const change = (what: string, preferences: Parameters<typeof updateThreadPreferences>[1]) => attempt(what, () => updateThreadPreferences(thread.id, preferences));
    const putAway = async () => {
        const isArchived = !membership?.isArchived;
        if ((await change('Unable to archive the conversation', { isArchived })) && isArchived) onGone();
    };
    const openSearch = () => {
        setLimit((current) => Math.max(current, SEARCHED));
        setSearch('');
    };
    const button = 'flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#1B1B1B] outline-none hover:bg-[#F0F0F0] focus-visible:ring-2 focus-visible:ring-[#2C6BED]';

    return (
        <>
            <header className="flex h-14 shrink-0 items-center gap-1 border-b border-[#E9E9E9] px-2 sm:px-4">
                <button type="button" aria-label="Back to all messages" onClick={onBack} className={cn(button, 'md:hidden')}>
                    <ArrowLeft className="h-5 w-5" />
                </button>
                <div className="flex min-w-0 flex-1 items-center gap-3 px-1">
                    <ThreadFace thread={thread} words={words} people={people} size="small" />
                    <div className="min-w-0">
                        <h2 className="flex text-[15px] font-semibold leading-5 text-[#1B1B1B]">
                            <button type="button" onClick={() => setShowingPeople(true)} title="See who is in it" className="min-w-0 truncate rounded outline-none hover:underline focus-visible:ring-2 focus-visible:ring-[#2C6BED]">
                                {words.name}
                            </button>
                        </h2>
                        <p className={cn('truncate text-xs leading-4', typing ? 'text-[#2C6BED]' : 'text-[#5E5E5E]')} aria-live="polite">
                            {under}
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    aria-label="Filter this conversation"
                    aria-pressed={filter !== null}
                    onClick={() => {
                        if (!filter) onFilter(filterOn(null));
                        setFilterOpen(!filter || !isFilterOpen);
                    }}
                    className={cn(button, filter && 'bg-[#E3ECFD] text-[#2C6BED] hover:bg-[#D3E0FB]')}
                >
                    <ListFilter className="h-[18px] w-[18px]" />
                </button>
                <button type="button" aria-label="Search in this conversation" aria-pressed={search !== null} onClick={() => (search === null ? openSearch() : setSearch(null))} className={button}>
                    <Search className="h-[18px] w-[18px]" />
                </button>
                <DropdownMenu>
                    <DropdownMenuTrigger aria-label="More about this conversation" className={button}>
                        <MoreHorizontal className="h-5 w-5" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="min-w-[13rem] rounded-xl p-1.5">
                        <DropdownMenuItem onSelect={() => setShowingPeople(true)}>
                            <Users className="mr-2.5 h-4 w-4" />
                            {thread.threadType === 'group' && membership ? 'Name and people' : 'People'}
                        </DropdownMenuItem>
                        {membership ? (
                            <>
                                <DropdownMenuItem onSelect={() => void change('Unable to change the notifications', { notificationLevel: isMuted ? 'all' : 'mute' })}>
                                    {isMuted ? <Bell className="mr-2.5 h-4 w-4" /> : <BellOff className="mr-2.5 h-4 w-4" />}
                                    {isMuted ? 'Unmute notifications' : 'Mute notifications'}
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem onSelect={() => void change('Unable to pin the conversation', { isPinned: !membership.pinnedAt })}>
                                    {membership.pinnedAt ? <PinOff className="mr-2.5 h-4 w-4" /> : <Pin className="mr-2.5 h-4 w-4" />}
                                    {membership.pinnedAt ? 'Unpin' : 'Pin to the top'}
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => void putAway()}>
                                    {membership.isArchived ? <ArchiveRestore className="mr-2.5 h-4 w-4" /> : <Archive className="mr-2.5 h-4 w-4" />}
                                    {membership.isArchived ? 'Unarchive' : 'Archive'}
                                </DropdownMenuItem>
                            </>
                        ) : null}
                        {membership?.memberRole === 'watcher' ? (
                            <DropdownMenuItem onSelect={() => void attempt('Unable to stop watching', () => stopWatchingThread(thread.id)).then((isDone) => isDone && onGone())}>
                                <EyeOff className="mr-2.5 h-4 w-4" />
                                Stop watching
                            </DropdownMenuItem>
                        ) : null}
                    </DropdownMenuContent>
                </DropdownMenu>
            </header>

            {filter ? (
                <>
                    <FilterBar filter={filter} read={filtered} people={people} onChange={changeFilter} place={place} onStep={step} isOpen={isFilterOpen} onToggle={() => setFilterOpen(!isFilterOpen)} />
                    {isFilterOpen ? <FilterPanel filter={filter} read={filtered} people={people} onChange={changeFilter} onClose={() => (isNarrowed(filter) ? setFilterOpen(false) : changeFilter(null))} /> : null}
                </>
            ) : null}

            {search !== null ? (
                <div className="flex shrink-0 items-center gap-2 border-b border-[#E9E9E9] px-4 py-2">
                    <Search className="h-4 w-4 text-[#5E5E5E]" aria-hidden />
                    <input
                        autoFocus
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        onKeyDown={(event) => event.key === 'Escape' && setSearch(null)}
                        placeholder="Search in this conversation"
                        aria-label="Search in this conversation"
                        className="min-w-0 flex-1 bg-transparent text-base text-[#1B1B1B] outline-none placeholder:text-[#6E6E6E]"
                    />
                    {wanted ? <span className="text-xs tabular-nums text-[#5E5E5E]">{found.length} found</span> : null}
                    <button type="button" aria-label="Close the search" onClick={() => setSearch(null)} className={button}>
                        <X className="h-4 w-4" />
                    </button>
                </div>
            ) : null}

            <div className="relative min-h-0 flex-1">
                {/* Laid out from its end, so that it opens at the newest message, stays there as more come, and does not move as
                    older ones are added above. */}
                <div
                    ref={list}
                    data-testid="messages"
                    onScroll={({ currentTarget: { scrollTop, scrollHeight, clientHeight } }) => {
                        setAway(scrollTop < -300);
                        if (scrollHeight - clientHeight + scrollTop >= 600 || !hasMore) return;
                        if (isAlone) setMatchLimit(matchIds.length + PAGE);
                        else setLimit(data.length + PAGE);
                    }}
                    className="flex h-full flex-col-reverse overflow-y-auto overscroll-contain"
                >
                    <div className="pb-3 pt-4">
                        {error ? <p className="mx-4 rounded-xl bg-[#FCEBE7] px-4 py-3 text-sm text-[#C13215]">These messages could not be read on this device. {error.message}</p> : null}
                        {hasMore || (isLoading && held.length === 0) || (isAlone && filtered.isLoading) ? (
                            <Loader2 className="mx-auto h-5 w-5 animate-spin text-[#9A9A9A]" aria-label="Loading messages" />
                        ) : wanted ? null : isAlone ? (
                            days.length === 0 ? <p className="px-6 py-10 text-center text-sm text-[#5E5E5E]">Nobody has said anything about this here.</p> : null
                        ) : (
                            <div className="flex flex-col items-center gap-1 px-6 py-8 text-center">
                                <ThreadFace thread={thread} words={words} people={people} size="large" />
                                <div className="mt-2 text-xl font-semibold text-[#1B1B1B]">{words.name}</div>
                                {words.people ? <div className="max-w-md text-sm text-[#5E5E5E]">{words.people}</div> : null}
                                {days.length === 0 && !error ? <div className="mt-2 text-sm text-[#5E5E5E]">No messages yet. Say hello.</div> : null}
                            </div>
                        )}
                        {wanted && days.length === 0 ? <p className="px-6 py-10 text-center text-sm text-[#5E5E5E]">Nothing here says “{search?.trim()}”.</p> : null}
                        {days.map((day) => (
                            <section key={day.key} aria-label={day.name}>
                                <div className="pointer-events-none sticky top-2 z-10 my-3 flex justify-center">
                                    <span className="rounded-full bg-white/95 px-3 py-1 text-xs font-medium text-[#5E5E5E] shadow-sm ring-1 ring-black/5">{day.name}</span>
                                </div>
                                {day.rows.map((row) => {
                                    const { key, message } = row;
                                    if (row.type === 'event') {
                                        return (
                                            <p key={key} className="mx-6 my-3 text-center text-xs text-[#5E5E5E]">
                                                {people.called(message.authorId)} {message.body}
                                            </p>
                                        );
                                    }
                                    const isInTime = message.authorId === me && message.editableUntil !== null && now < Date.parse(message.editableUntil);
                                    const isThere = !message.deletedAt && !message.sending;
                                    return (
                                        <MessageBubble
                                            key={key}
                                            message={message}
                                            isFirst={row.isFirst}
                                            isLast={row.isLast}
                                            thread={thread}
                                            people={people}
                                            isGroup={isGroup}
                                            now={now}
                                            canWrite={membership !== null}
                                            canEdit={isThere && isInTime && Boolean(message.body)}
                                            canDelete={isThere && (isInTime || isParent)}
                                            canPoint={isThere && membership !== null && (message.authorId === me || isParent)}
                                            about={message.about && labeled.has(message.id) ? thingOf(message.about) : null}
                                            isPointedOut={pointedOut === message.id || (place > 0 && matchId === message.id)}
                                            actions={actions}
                                        />
                                    );
                                })}
                            </section>
                        ))}
                        {typing ? (
                            <div className="mt-3 flex px-3 sm:px-4" aria-hidden>
                                <span className={cn('flex h-9 items-center gap-1 rounded-[18px] bg-[#E9E9E9] px-3.5', isGroup && 'ml-9')}>
                                    {[0, 150, 300].map((delay) => (
                                        <span key={delay} className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#5E5E5E] motion-reduce:animate-none" style={{ animationDelay: `${delay}ms` }} />
                                    ))}
                                </span>
                            </div>
                        ) : null}
                    </div>
                </div>
                {isAway ? (
                    <button
                        type="button"
                        aria-label="To the newest message"
                        onClick={() => toNewest()}
                        className="absolute bottom-3 right-4 flex h-10 w-10 items-center justify-center rounded-full bg-white text-[#1B1B1B] shadow-md ring-1 ring-black/10 outline-none hover:bg-[#F6F6F6] focus-visible:ring-2 focus-visible:ring-[#2C6BED]"
                    >
                        <ChevronDown className="h-5 w-5" />
                    </button>
                ) : null}
                <WayBackButton className="absolute bottom-3 left-1/2 -translate-x-1/2" />
            </div>

            {membership ? (
                <MessageBox
                    thread={thread}
                    shown={shown}
                    people={people}
                    isParent={isParent}
                    now={now}
                    answering={answering}
                    editing={editing}
                    onEndEdit={() => setEditing(null)}
                    onSaveEdit={(message, body) => attempt('Unable to change the message', () => editMessage(message.id, body))}
                    onOpenThing={(pointer) => onOpenThing(pointer, null)}
                    onSend={(message) => {
                        outbox.send(message);
                        setSearch(null);
                        // Whoever sends something sees it, whatever the conversation was narrowed to.
                        if (filter && isAlone && !passes(filtered.outline, filter, { authorId: me, about: message.about ?? null })) changeFilter(null);
                        toNewest('auto');
                    }}
                    onTyping={presence.setComposing}
                />
            ) : (
                <div className="flex flex-wrap items-center gap-3 border-t border-[#E9E9E9] bg-[#F6F6F6] px-4 py-3 text-sm text-[#1B1B1B]">
                    <Shield className="h-4 w-4 shrink-0 text-[#5E5E5E]" aria-hidden />
                    <span className="min-w-[12rem] flex-1">You’re looking in on this conversation as a parent. Join it to write, and to hear of new messages.</span>
                    <button
                        type="button"
                        onClick={() => void attempt('Unable to join the conversation', () => watchThread(thread.id))}
                        className="inline-flex items-center gap-2 rounded-full bg-[#2C6BED] px-4 py-2 text-sm font-semibold text-white outline-none hover:bg-[#1851B4] focus-visible:ring-2 focus-visible:ring-[#2C6BED] focus-visible:ring-offset-2"
                    >
                        <Eye className="h-4 w-4" aria-hidden />
                        Join
                    </button>
                </div>
            )}

            {details ? (
                <MessageDetails message={details} thread={thread} people={people} onRemoveReaction={(emoji) => actions.react(details, emoji)} onClose={() => setDetailsOf(null)} />
            ) : null}
            {isShowingPeople ? <ThreadPeople thread={thread} words={words} people={people} online={new Set(presence.peers.map(({ familyMemberId }) => familyMemberId))} attempt={attempt} onClose={() => setShowingPeople(false)} /> : null}
            {pointing ? (
                <ThingPicker
                    title="This is about…"
                    threadId={thread.id}
                    people={peopleIn(thread)}
                    offersNothing={pointing.about !== null}
                    onPick={(about) => {
                        setPointing(null);
                        void attempt('Unable to change what the message is about', () => pointMessage(pointing.id, about));
                    }}
                    onClose={() => setPointing(null)}
                />
            ) : null}
            <AlertDialog open={removing !== null} onOpenChange={(isOpen) => !isOpen && setRemoving(null)}>
                <AlertDialogContent className="max-w-sm">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete this message?</AlertDialogTitle>
                        <AlertDialogDescription>It is deleted for everyone in the conversation, with anything sent with it. This cannot be undone.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            className="bg-[#C13215] text-white hover:bg-[#A02510]"
                            onClick={() => {
                                const message = removing;
                                if (message) void attempt('Unable to delete the message', () => removeMessage(message.id));
                            }}
                        >
                            Delete
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
