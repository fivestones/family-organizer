'use client';

import { memo, useState, type MouseEvent, type ReactNode } from 'react';
import { AlertCircle, ArrowUpRight, Check, CheckCheck, ClipboardCheck, Clock, CloudOff, Copy, Info, Link2, ListFilter, Megaphone, MoreHorizontal, Pencil, Reply, SmilePlus, Trash2, TriangleAlert } from 'lucide-react';
import { getAttachmentKind } from '@family-organizer/shared-core';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
    answeredInWords,
    deletedInWords,
    MESSAGE_MARKS,
    messageTime,
    momentName,
    MORE_REACTIONS,
    QUICK_REACTIONS,
    reactionsOn,
    receivedBy,
    textParts,
    type MessageImportance,
    type MessageReplyTarget,
    type MessageThread,
    type ShownMessage,
    type Thing,
} from '@/lib/data';
import { ThingLabel } from '@/components/sync/things/ThingLabel';
import { cn } from '@/lib/utils';
import { MessageFiles, whereOf, widthOf } from './MessageFiles';
import { Face, type People } from './people';

export const MARK_ICONS: Record<Exclude<MessageImportance, 'normal'>, typeof Megaphone> = { needs_ack: ClipboardCheck, urgent: TriangleAlert, announcement: Megaphone };

/** The message another answers, over that one and over the field while it is being answered. */
export function Quote({ message, people, look, onOpen }: { message: MessageReplyTarget; people: People; look: 'own' | 'other' | 'field'; onOpen?: () => void }) {
    const photo = message.deletedAt ? undefined : message.attachments.find((file) => getAttachmentKind(file) === 'image');
    const inside = (
        <>
            <span className="w-1 shrink-0 self-stretch" style={{ backgroundColor: look === 'own' ? 'rgba(255,255,255,.75)' : people.colorOf(message.authorId) }} />
            <span className="min-w-0 flex-1 px-2.5 py-1.5 text-left">
                <span className="block truncate text-[13px] font-semibold" style={look === 'own' ? undefined : { color: people.colorOf(message.authorId) }}>
                    {people.called(message.authorId)}
                </span>
                <span className={cn('line-clamp-2 break-words text-[13px] leading-[18px]', message.deletedAt && 'italic opacity-75')}>{answeredInWords(message)}</span>
            </span>
            {/* eslint-disable-next-line @next/next/no-img-element -- It is served by a route that asks who is reading. */}
            {photo ? <img src={whereOf(photo.url)} alt="" className="h-[52px] w-[52px] shrink-0 object-cover" /> : null}
        </>
    );
    const box = cn('flex w-full items-center overflow-hidden rounded-lg', look === 'own' ? 'bg-white/20' : look === 'other' ? 'bg-white/70' : 'bg-[#F0F0F0]');
    return onOpen ? (
        <button type="button" onClick={onOpen} className={cn(box, 'outline-none focus-visible:ring-2 focus-visible:ring-current')} aria-label={`Go to what ${people.called(message.authorId)} said`}>
            {inside}
        </button>
    ) : (
        <div className={box}>{inside}</div>
    );
}

/** What a message says, with the addresses in it to open. */
const Said = ({ body }: { body: string }) => (
    <>
        {textParts(body).map(({ text, href }, index) =>
            href ? (
                <a key={index} href={href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                    {text}
                </a>
            ) : (
                text
            )
        )}
    </>
);

export interface BubbleActions {
    reply: (message: ShownMessage) => void;
    edit: (message: ShownMessage) => void;
    remove: (message: ShownMessage) => void;
    /** To say what it is about. */
    point: (message: ShownMessage) => void;
    /** Opens what it is about. */
    openThing: (message: ShownMessage) => void;
    /** Narrows the conversation down to what it is about. */
    filter: (message: ShownMessage) => void;
    details: (message: ShownMessage) => void;
    react: (message: ShownMessage, emoji: string) => void;
    acknowledge: (message: ShownMessage) => void;
    /** Shows the message another answers, where it stands. */
    goTo: (messageId: string) => void;
    tryAgain: (message: ShownMessage) => void;
    discard: (message: ShownMessage) => void;
}

interface MessageBubbleProps {
    message: ShownMessage;
    isFirst: boolean;
    isLast: boolean;
    thread: MessageThread;
    people: People;
    /** With more than one other, each message says whose it is. */
    isGroup: boolean;
    /** The server's clock, to the nearest few seconds. */
    now: number;
    /** Whether whoever is reading may write here. */
    canWrite: boolean;
    canEdit: boolean;
    canDelete: boolean;
    canPoint?: boolean;
    /** What it is about, where it says so. Of several in a row about the same thing, the first does. */
    about?: Thing | null;
    /** Away from its conversation, a message does nothing but lead there. */
    onShow?: (message: ShownMessage) => void;
    /** Just gone to. */
    isPointedOut: boolean;
    actions: BubbleActions;
}

/** How long the time under a message is, so that its last line leaves room for it. In units of the time's own size. */
const roomFor = (time: string, extras: number) => ({ width: `${time.length * 0.56 + extras + 0.9}em` });

export const MessageBubble = memo(function MessageBubble({ message, isFirst, isLast, thread, people, isGroup, now, canWrite, canEdit, canDelete, canPoint = false, about = null, onShow, isPointedOut, actions }: MessageBubbleProps) {
    const [isMenuOpen, setMenuOpen] = useState(false);
    const [isReacting, setReacting] = useState(false);
    const [showsMore, setShowsMore] = useState(false);
    const { me } = people;
    const isOwn = message.authorId === me;
    const isDeleted = Boolean(message.deletedAt);
    const isSettled = !message.sending;
    const reactions = reactionsOn(message, me);
    const { read, acknowledged, awaited } = receivedBy(message, thread);
    const mark = isDeleted ? undefined : MESSAGE_MARKS.find(({ importance }) => importance === message.importance);
    const MarkIcon = mark ? MARK_ICONS[mark.importance] : null;
    const photosOnly = !message.body && !isDeleted && message.attachments.length > 0 && message.attachments.every((file) => ['image', 'video'].includes(getAttachmentKind(file)));
    const asked = acknowledged.length + awaited.length;
    const canReact = canWrite && isSettled && !isDeleted;

    const time = messageTime(message.createdAt, now);
    const hasMeta = isLast || Boolean(message.sending) || (Boolean(message.editedAt) && !isDeleted);
    const status = !isOwn ? null : message.sending === 'waiting' || message.sending === 'later' ? (
        <Clock className="h-3 w-3" aria-label={message.sending === 'waiting' ? 'Sending' : 'Not sent yet'} />
    ) : message.sending === 'failed' ? null : read.length > 0 ? (
        <CheckCheck className="h-3.5 w-3.5" aria-label={thread.threadType === 'direct' ? 'Read' : `Read by ${read.map(people.called).join(', ')}`} />
    ) : (
        <Check className="h-3.5 w-3.5" aria-label="Sent" />
    );
    const editedWord = message.editedAt && !isDeleted ? 'Edited · ' : '';

    const openMenu = (event: MouseEvent) => {
        // What is on the bubble to press keeps its own use, and so does a stretch of its words picked out to copy.
        if ((event.target as HTMLElement).closest('a, button, input, video') || window.getSelection()?.toString()) return;
        if (onShow) {
            if (event.type === 'click' && isSettled) onShow(message);
            return;
        }
        event.preventDefault();
        setMenuOpen(true);
    };
    const copy = () => void navigator.clipboard?.writeText(message.body).catch(() => undefined);
    const eachOf = (some: readonly string[], each: (emoji: string, isMine: boolean) => ReactNode) => some.map((emoji) => each(emoji, reactions.some((one) => one.emoji === emoji && one.isMine)));
    const emojiLook = (isMine: boolean) => cn('flex h-9 w-9 cursor-pointer items-center justify-center rounded-full p-0 text-[22px] leading-none outline-none transition-transform hover:scale-125 focus-visible:bg-[#E9E9E9]', isMine && 'bg-[#DEDEDE]');
    const control = 'flex h-8 w-8 items-center justify-center rounded-full text-[#5E5E5E] outline-none hover:bg-[#E9E9E9] hover:text-[#1B1B1B] focus-visible:ring-2 focus-visible:ring-[#2C6BED]';

    return (
        <div
            // The same message can stand beside its conversation as well. The one in it is the one to go to.
            id={onShow ? undefined : `message-${message.id}`}
            data-testid="message"
            className={cn('group/message flex items-end gap-2 px-3 sm:px-4', isOwn && 'flex-row-reverse', isFirst ? 'mt-3' : 'mt-[3px]', reactions.length > 0 && 'mb-4')}
        >
            {isGroup && !isOwn ? <span className="w-7 shrink-0">{isLast ? <Face id={message.authorId} people={people} /> : null}</span> : null}

            <div className="relative min-w-0 max-w-[min(82%,34rem)]">
                <div
                    title={momentName(message.createdAt, 'short')}
                    style={{ width: isDeleted ? undefined : widthOf(message), maxWidth: '100%' }}
                    onContextMenu={openMenu}
                    // A finger has nothing to point with, so a tap brings up what a mouse finds beside the message.
                    onClick={(event) => {
                        if (onShow || window.matchMedia('(hover: none)').matches) openMenu(event);
                    }}
                    className={cn(
                        'relative overflow-hidden rounded-[18px] text-[15px] leading-[21px] transition-shadow',
                        isDeleted ? 'border border-[#D0D0D0] text-[#5E5E5E]' : isOwn ? 'bg-[#2C6BED] text-white' : 'bg-[#E9E9E9] text-[#1B1B1B]',
                        isOwn ? [!isFirst && 'rounded-tr-[4px]', !isLast && 'rounded-br-[4px]'] : [!isFirst && 'rounded-tl-[4px]', !isLast && 'rounded-bl-[4px]'],
                        message.sending === 'failed' && 'opacity-70',
                        onShow && isSettled && 'cursor-pointer',
                        isPointedOut && 'ring-4 ring-[#F5C343]'
                    )}
                >
                    {(isGroup && !isOwn && isFirst) || (mark && MarkIcon) ? (
                        <div className="px-3 pb-0.5 pt-[7px]">
                            {isGroup && !isOwn && isFirst ? (
                                <div className="text-[13px] font-semibold leading-[18px]" style={{ color: people.colorOf(message.authorId) }}>
                                    {people.called(message.authorId)}
                                </div>
                            ) : null}
                            {mark && MarkIcon ? (
                                <div className={cn('flex items-center gap-1 text-[13px] font-semibold leading-[18px]', isOwn ? 'text-white' : message.importance === 'urgent' ? 'text-[#C13215]' : 'text-[#5E5E5E]')}>
                                    <MarkIcon className="h-3.5 w-3.5" aria-hidden />
                                    {mark.sent}
                                </div>
                            ) : null}
                        </div>
                    ) : null}
                    {about && !isDeleted ? (
                        <div className="flex px-2 pb-0.5 pt-2">
                            <ThingLabel thing={about} look={isOwn ? 'own' : 'other'} onOpen={() => actions.openThing(message)} onHold={onShow ? undefined : () => actions.filter(message)} />
                        </div>
                    ) : null}
                    {message.replyTo && !isDeleted ? (
                        <div className="px-2 pb-0.5 pt-2">
                            <Quote message={message.replyTo} people={people} look={isOwn ? 'own' : 'other'} onOpen={onShow ? undefined : () => actions.goTo(message.replyTo!.id)} />
                        </div>
                    ) : null}
                    {!isDeleted && message.attachments.length > 0 ? <MessageFiles files={message.attachments} hasWords={Boolean(message.body)} isOwn={isOwn} /> : null}

                    {isDeleted || message.body ? (
                        <div className={cn('whitespace-pre-wrap break-words px-3 pb-[7px] pt-[5px]', isDeleted && 'italic')}>
                            {isDeleted ? deletedInWords(message, people.names, me) : <Said body={message.body} />}
                            {hasMeta ? <span aria-hidden className="inline-block h-px text-[11px]" style={roomFor(editedWord + time, status ? 1.6 : 0)} /> : null}
                        </div>
                    ) : hasMeta && !photosOnly ? (
                        <div className="h-5" />
                    ) : null}
                    {hasMeta ? (
                        <span
                            className={cn(
                                'pointer-events-none absolute bottom-[6px] right-3 flex items-center gap-1 text-[11px] leading-[14px]',
                                photosOnly ? 'bottom-2 right-2 rounded-full bg-black/45 px-2 py-0.5 text-white' : isOwn && !isDeleted ? 'text-white/80' : 'text-[#5E5E5E]'
                            )}
                        >
                            {editedWord}
                            {time}
                            {status}
                        </span>
                    ) : null}
                </div>

                {asked > 0 && isSettled ? (
                    <div className={cn('mt-1 flex flex-wrap items-center gap-2 text-xs', isOwn && 'justify-end')}>
                        {awaited.includes(me) && canWrite ? (
                            <button
                                type="button"
                                onClick={() => actions.acknowledge(message)}
                                className="inline-flex items-center gap-1.5 rounded-full bg-[#2C6BED] px-3.5 py-1.5 text-[13px] font-semibold text-white outline-none hover:bg-[#1851B4] focus-visible:ring-2 focus-visible:ring-[#2C6BED] focus-visible:ring-offset-2"
                            >
                                <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden />
                                Acknowledge
                            </button>
                        ) : null}
                        <button type="button" onClick={() => actions.details(message)} className="font-medium text-[#5E5E5E] underline-offset-2 outline-none hover:underline focus-visible:underline">
                            {acknowledged.includes(me) ? 'You acknowledged · ' : ''}
                            {acknowledged.length} of {asked} acknowledged
                        </button>
                    </div>
                ) : null}

                {message.sending === 'failed' ? (
                    <div className="mt-1 flex items-center justify-end gap-2 text-xs text-[#C13215]">
                        <AlertCircle className="h-3.5 w-3.5" aria-hidden />
                        Not sent
                        <button type="button" onClick={() => actions.tryAgain(message)} className="font-semibold underline underline-offset-2">
                            Try again
                        </button>
                        <button type="button" onClick={() => actions.discard(message)} className="font-semibold underline underline-offset-2">
                            Delete
                        </button>
                    </div>
                ) : message.sending === 'later' ? (
                    <div className="mt-1 flex items-center justify-end gap-2 text-xs text-[#5E5E5E]">
                        <CloudOff className="h-3.5 w-3.5 shrink-0" aria-hidden />
                        Not sent yet. It sends when you’re back online.
                        <button type="button" onClick={() => actions.discard(message)} className="font-semibold text-[#1B1B1B] underline underline-offset-2">
                            Delete
                        </button>
                    </div>
                ) : null}

                {reactions.length > 0 ? (
                    <button
                        type="button"
                        onClick={() => actions.details(message)}
                        aria-label={`Reactions: ${reactions.map(({ emoji, by }) => `${emoji} ${by.map(people.called).join(', ')}`).join('; ')}`}
                        className={cn('absolute -bottom-[18px] flex gap-0.5 outline-none focus-visible:ring-2 focus-visible:ring-[#2C6BED]', asked > 0 && 'static mt-1', isOwn ? 'right-2.5' : 'left-2.5')}
                    >
                        {reactions.map(({ emoji, by, isMine }) => (
                            <span key={emoji} className={cn('flex h-6 items-center gap-1 rounded-full border-2 border-white px-1.5 text-sm leading-none', isMine ? 'bg-[#C5D8FA]' : 'bg-[#E9E9E9]')}>
                                {emoji}
                                {by.length > 1 ? <span className="text-[11px] font-semibold text-[#1B1B1B]">{by.length}</span> : null}
                            </span>
                        ))}
                    </button>
                ) : null}
            </div>

            {onShow && isSettled ? (
                <button
                    type="button"
                    aria-label="Show in the conversation"
                    title="Show in the conversation"
                    onClick={() => onShow(message)}
                    className={cn(control, 'shrink-0 self-center opacity-0 transition-opacity focus-visible:opacity-100 group-hover/message:opacity-100')}
                >
                    <ArrowUpRight className="h-[18px] w-[18px]" />
                </button>
            ) : isSettled ? (
                <div
                    className={cn(
                        'flex shrink-0 items-center self-center opacity-0 transition-opacity focus-within:opacity-100 group-hover/message:opacity-100 [@media(hover:none)]:w-0 [@media(hover:none)]:overflow-hidden',
                        isOwn && 'flex-row-reverse',
                        (isMenuOpen || isReacting) && 'opacity-100'
                    )}
                >
                    {canReact ? (
                        <>
                            <Popover
                                open={isReacting}
                                onOpenChange={(isOpen) => {
                                    setReacting(isOpen);
                                    if (isOpen) setShowsMore(false);
                                }}
                            >
                                <PopoverTrigger className={control} aria-label="React">
                                    <SmilePlus className="h-[18px] w-[18px]" />
                                </PopoverTrigger>
                                <PopoverContent side="top" className={cn('w-auto gap-0.5 p-1.5 shadow-lg', showsMore ? 'grid max-h-72 grid-cols-8 overflow-y-auto rounded-3xl' : 'flex rounded-full')}>
                                    {eachOf(showsMore ? [...QUICK_REACTIONS, ...MORE_REACTIONS] : QUICK_REACTIONS, (emoji, isMine) => (
                                        <button
                                            key={emoji}
                                            type="button"
                                            aria-label={`React with ${emoji}`}
                                            aria-pressed={isMine}
                                            onClick={() => {
                                                setReacting(false);
                                                actions.react(message, emoji);
                                            }}
                                            className={emojiLook(isMine)}
                                        >
                                            {emoji}
                                        </button>
                                    ))}
                                    {showsMore ? null : (
                                        <button type="button" aria-label="More reactions" title="More reactions" onClick={() => setShowsMore(true)} className={cn(control, 'h-9 w-9')}>
                                            <MoreHorizontal className="h-5 w-5" />
                                        </button>
                                    )}
                                </PopoverContent>
                            </Popover>
                            <button type="button" className={control} aria-label="Reply" onClick={() => actions.reply(message)}>
                                <Reply className="h-[18px] w-[18px]" />
                            </button>
                        </>
                    ) : null}
                    <DropdownMenu open={isMenuOpen} onOpenChange={setMenuOpen}>
                        <DropdownMenuTrigger className={control} aria-label="More about this message">
                            <MoreHorizontal className="h-[18px] w-[18px]" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align={isOwn ? 'end' : 'start'} className="min-w-[12rem] rounded-xl p-1.5">
                            {canReact ? (
                                <>
                                    <div className="flex">
                                        {eachOf(QUICK_REACTIONS, (emoji, isMine) => (
                                            <DropdownMenuItem key={emoji} aria-label={`React with ${emoji}`} onSelect={() => actions.react(message, emoji)} className={emojiLook(isMine)}>
                                                {emoji}
                                            </DropdownMenuItem>
                                        ))}
                                        <DropdownMenuItem
                                            aria-label="More reactions"
                                            onSelect={() => {
                                                setShowsMore(true);
                                                setReacting(true);
                                            }}
                                            className={cn(emojiLook(false), 'text-[#5E5E5E]')}
                                        >
                                            <MoreHorizontal className="h-5 w-5" />
                                        </DropdownMenuItem>
                                    </div>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem onSelect={() => actions.reply(message)}>
                                        <Reply className="mr-2.5 h-4 w-4" />
                                        Reply
                                    </DropdownMenuItem>
                                </>
                            ) : null}
                            {message.body && !isDeleted ? (
                                <DropdownMenuItem onSelect={copy}>
                                    <Copy className="mr-2.5 h-4 w-4" />
                                    Copy text
                                </DropdownMenuItem>
                            ) : null}
                            {canEdit ? (
                                <DropdownMenuItem onSelect={() => actions.edit(message)}>
                                    <Pencil className="mr-2.5 h-4 w-4" />
                                    Edit
                                </DropdownMenuItem>
                            ) : null}
                            {canPoint ? (
                                <DropdownMenuItem onSelect={() => actions.point(message)}>
                                    <Link2 className="mr-2.5 h-4 w-4" />
                                    This is about…
                                </DropdownMenuItem>
                            ) : null}
                            {message.about && !isDeleted ? (
                                <DropdownMenuItem onSelect={() => actions.filter(message)}>
                                    <ListFilter className="mr-2.5 h-4 w-4" />
                                    Messages about the same
                                </DropdownMenuItem>
                            ) : null}
                            <DropdownMenuItem onSelect={() => actions.details(message)}>
                                <Info className="mr-2.5 h-4 w-4" />
                                Info
                            </DropdownMenuItem>
                            {canDelete ? (
                                <DropdownMenuItem onSelect={() => actions.remove(message)} className="text-[#C13215] focus:text-[#C13215]">
                                    <Trash2 className="mr-2.5 h-4 w-4" />
                                    Delete
                                </DropdownMenuItem>
                            ) : null}
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            ) : null}
        </div>
    );
});
