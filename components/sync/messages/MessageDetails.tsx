'use client';

import type { ReactNode } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { momentName, reactionsOn, receivedBy, type MessageThread, type ThreadInWords, type ShownMessage } from '@/lib/data';
import { Face, type People } from './people';

function Section({ title, ids, people, note }: { title: string; ids: readonly string[]; people: People; note?: (id: string) => ReactNode }) {
    if (ids.length === 0) return null;
    return (
        <section>
            <h3 className="text-[13px] font-semibold text-[#5E5E5E]">{title}</h3>
            <ul className="mt-1.5 space-y-1.5">
                {ids.map((id) => (
                    <li key={id} className="flex items-center gap-3 text-sm">
                        <Face id={id} people={people} className="h-8 w-8 text-sm" />
                        <span className="min-w-0 flex-1 truncate">{people.called(id)}</span>
                        {note?.(id)}
                    </li>
                ))}
            </ul>
        </section>
    );
}

/** When a message was sent, who has read it, who has acknowledged it, and who gave it what. */
export function MessageDetails({ message, thread, people, onRemoveReaction, onClose }: { message: ShownMessage; thread: MessageThread; people: People; onRemoveReaction: (emoji: string) => void; onClose: () => void }) {
    const { read, unread, acknowledged, awaited } = receivedBy(message, thread);
    const reactions = reactionsOn(message, people.me);
    return (
        <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DialogContent className="max-w-sm">
                <DialogHeader className="text-left">
                    <DialogTitle>Message details</DialogTitle>
                    <DialogDescription>
                        Sent {momentName(message.createdAt, 'short')}
                        {message.editedAt && !message.deletedAt ? <span className="block">Edited {momentName(message.editedAt, 'short')}</span> : null}
                    </DialogDescription>
                </DialogHeader>
                {reactions.map(({ emoji, by }) => (
                    <Section
                        key={emoji}
                        title={emoji}
                        ids={by}
                        people={people}
                        note={(id) =>
                            id === people.me ? (
                                <button type="button" onClick={() => onRemoveReaction(emoji)} className="text-xs font-medium text-[#2C6BED] hover:underline">
                                    Remove
                                </button>
                            ) : null
                        }
                    />
                ))}
                <Section title="Acknowledged" ids={acknowledged} people={people} />
                <Section title="Not acknowledged yet" ids={awaited} people={people} />
                <Section title="Read by" ids={read} people={people} />
                <Section title="Not read yet" ids={unread} people={people} />
            </DialogContent>
        </Dialog>
    );
}

/** Who is in a thread. */
export function ThreadPeople({ thread, words, people, online, onClose }: { thread: MessageThread; words: ThreadInWords; people: People; online: ReadonlySet<string>; onClose: () => void }) {
    const isWatching = new Set(thread.members.filter(({ memberRole }) => memberRole === 'watcher').map(({ familyMemberId }) => familyMemberId));
    const inOrder = people.ids.filter((id) => thread.members.some(({ familyMemberId }) => familyMemberId === id));
    return (
        <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DialogContent className="max-w-sm">
                <DialogHeader className="text-left">
                    <DialogTitle>{words.name}</DialogTitle>
                    <DialogDescription>
                        {inOrder.length} {inOrder.length === 1 ? 'person' : 'people'}
                    </DialogDescription>
                </DialogHeader>
                <Section
                    title="In this conversation"
                    ids={inOrder}
                    people={people}
                    note={(id) => <span className="text-xs text-[#5E5E5E]">{[isWatching.has(id) && 'Watching', online.has(id) && 'Here now'].filter(Boolean).join(' · ')}</span>}
                />
            </DialogContent>
        </Dialog>
    );
}
