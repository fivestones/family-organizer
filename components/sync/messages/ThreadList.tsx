'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { Archive, ArrowLeft, Bell, BellOff, Eye, MoreHorizontal, Search, Shield, SquarePen, X } from 'lucide-react';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { arrangeThreads, threadInWords, threadPreview, threadTime, type MessageThread } from '@/lib/data';
import { cn } from '@/lib/utils';
import { ThreadFace, type People } from './people';

interface RowProps {
    thread: MessageThread;
    unread: number;
    people: People;
    now: number;
    isOpen: boolean;
    onOpen: () => void;
}

function ThreadRow({ thread, unread, people, now, isOpen, onOpen }: RowProps) {
    const words = threadInWords(thread, people.names, people.me);
    return (
        <button
            type="button"
            aria-current={isOpen || undefined}
            onClick={onOpen}
            className={cn('flex w-full items-center gap-3 rounded-[10px] px-2.5 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2C6BED]', isOpen ? 'bg-[#DCDCDC]' : 'hover:bg-[#E9E9E9]')}
        >
            <ThreadFace thread={thread} words={words} people={people} />
            <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-2">
                    <span className={cn('truncate text-sm text-[#1B1B1B]', unread > 0 ? 'font-bold' : 'font-semibold')}>{words.name}</span>
                    {thread.membership?.notificationLevel === 'mute' ? <BellOff className="h-3 w-3 shrink-0 self-center text-[#5E5E5E]" aria-label="Muted" /> : null}
                    <span className={cn('ml-auto shrink-0 text-xs', unread > 0 ? 'font-semibold text-[#1B1B1B]' : 'text-[#5E5E5E]')}>{threadTime(thread.latestMessageAt, now)}</span>
                </span>
                <span className="mt-0.5 flex items-start gap-2">
                    <span className={cn('line-clamp-2 min-w-0 flex-1 break-words text-[13px] leading-[18px]', unread > 0 ? 'text-[#1B1B1B]' : 'text-[#5E5E5E]')}>{threadPreview(thread, people.names, people.me)}</span>
                    {unread > 0 ? (
                        <span className="mt-px flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[#2C6BED] px-1.5 text-[11px] font-semibold text-white" aria-label={`${unread} unread`}>
                            {unread > 99 ? '99+' : unread}
                        </span>
                    ) : null}
                </span>
            </span>
        </button>
    );
}

interface ThreadListProps {
    threads: readonly MessageThread[];
    unread: ReadonlyMap<string, number>;
    people: People;
    now: number;
    openId: string | null;
    isParent: boolean;
    /** Whether a parent also sees the conversations they are not in. */
    isOverseeing: boolean;
    onOversee: (isOverseeing: boolean) => void;
    onOpen: (threadId: string) => void;
    onNew: () => void;
    onSettings: () => void;
}

export function ThreadList({ threads, unread, people, now, openId, isParent, isOverseeing, onOversee, onOpen, onNew, onSettings }: ThreadListProps) {
    const [search, setSearch] = useState('');
    const [isInArchive, setInArchive] = useState(false);
    const { pinned, chats, overseen, archived } = useMemo(() => arrangeThreads(threads, { names: people.names, me: people.me, unread, search }), [people, search, threads, unread]);

    const button = 'flex h-9 w-9 items-center justify-center rounded-full text-[#1B1B1B] outline-none hover:bg-[#E9E9E9] focus-visible:ring-2 focus-visible:ring-[#2C6BED]';
    const listOf = (some: readonly MessageThread[], title?: ReactNode) =>
        some.length === 0 ? null : (
            <section>
                {title ? <h2 className="px-2.5 pb-1 pt-3 text-[13px] font-semibold text-[#1B1B1B]">{title}</h2> : null}
                {some.map((thread) => (
                    <ThreadRow key={thread.id} thread={thread} unread={unread.get(thread.id) ?? 0} people={people} now={now} isOpen={thread.id === openId} onOpen={() => onOpen(thread.id)} />
                ))}
            </section>
        );
    const theirs = isParent && isOverseeing ? overseen : [];
    // Someone searching is looking for a conversation wherever it was put.
    const isSearching = Boolean(search.trim());
    const nothing = isInArchive ? archived.length === 0 : pinned.length + chats.length + theirs.length + (isSearching ? archived.length : 0) === 0;

    return (
        <>
            <div className="flex h-14 shrink-0 items-center gap-1 px-4">
                {isInArchive ? (
                    <button type="button" aria-label="Back to all messages" onClick={() => setInArchive(false)} className={cn(button, '-ml-2')}>
                        <ArrowLeft className="h-5 w-5" />
                    </button>
                ) : null}
                <h1 className="flex-1 text-xl font-bold text-[#1B1B1B]">{isInArchive ? 'Archived' : 'Messages'}</h1>
                {isInArchive ? null : (
                    <>
                        <button type="button" aria-label="New message" title="New message" onClick={onNew} className={button}>
                            <SquarePen className="h-5 w-5" />
                        </button>
                        <DropdownMenu>
                            <DropdownMenuTrigger aria-label="More" className={button}>
                                <MoreHorizontal className="h-5 w-5" />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="min-w-[15rem] rounded-xl p-1.5">
                                <DropdownMenuItem onSelect={onSettings}>
                                    <Bell className="mr-2.5 h-4 w-4" />
                                    Notifications…
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => setInArchive(true)}>
                                    <Archive className="mr-2.5 h-4 w-4" />
                                    Archived conversations
                                </DropdownMenuItem>
                                {isParent ? (
                                    <DropdownMenuCheckboxItem checked={isOverseeing} onCheckedChange={(checked) => onOversee(checked === true)}>
                                        Show conversations I’m not in
                                    </DropdownMenuCheckboxItem>
                                ) : null}
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </>
                )}
            </div>
            <label className="mx-4 mb-2 flex h-8 shrink-0 items-center gap-2 rounded-lg bg-[#E3E3E3] px-2.5 focus-within:ring-1 focus-within:ring-[#2C6BED]">
                <Search className="h-4 w-4 shrink-0 text-[#5E5E5E]" aria-hidden />
                <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    onKeyDown={(event) => event.key === 'Escape' && setSearch('')}
                    placeholder="Search"
                    aria-label="Search the conversations"
                    className="min-w-0 flex-1 bg-transparent text-base text-[#1B1B1B] outline-none placeholder:text-[#6E6E6E] sm:text-sm"
                />
                {search ? (
                    <button type="button" aria-label="Clear the search" onClick={() => setSearch('')} className="text-[#5E5E5E] outline-none focus-visible:ring-2 focus-visible:ring-[#2C6BED]">
                        <X className="h-4 w-4" />
                    </button>
                ) : null}
            </label>

            <nav aria-label="Conversations" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
                {isInArchive ? (
                    listOf(archived)
                ) : (
                    <>
                        {listOf(pinned, 'Pinned')}
                        {listOf(chats, pinned.length > 0 || theirs.length > 0 ? 'Chats' : undefined)}
                        {listOf(
                            theirs,
                            <span className="flex items-center gap-1.5">
                                <Shield className="h-3.5 w-3.5 text-[#5E5E5E]" aria-hidden />
                                Conversations you’re not in
                                <button type="button" aria-label="Hide conversations I’m not in" onClick={() => onOversee(false)} className="ml-auto rounded text-xs font-medium text-[#2C6BED] outline-none hover:underline focus-visible:ring-2 focus-visible:ring-[#2C6BED]">
                                    Hide
                                </button>
                            </span>
                        )}
                        {isSearching ? listOf(archived, 'Archived') : null}
                    </>
                )}
                {nothing ? (
                    <p className="flex flex-col items-center gap-3 px-4 py-10 text-center text-sm text-[#5E5E5E]">
                        {isSearching ? `Nothing found for “${search.trim()}”.` : isInArchive ? 'Nothing is archived. A conversation you archive waits here until somebody writes in it.' : 'No conversations yet.'}
                    </p>
                ) : null}
                {isParent && isOverseeing && overseen.length === 0 && !isSearching && !isInArchive ? (
                    <p className="flex items-center gap-2 px-2.5 pt-4 text-xs text-[#5E5E5E]">
                        <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden />
                        There are no conversations you’re not in.
                    </p>
                ) : null}
            </nav>
        </>
    );
}
