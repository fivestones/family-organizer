'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { Composer, type Said } from '@/components/sync/messages/Composer';
import { MessageBubble, type BubbleActions } from '@/components/sync/messages/MessageBubble';
import type { Outbox } from '@/components/sync/messages/outbox';
import type { People } from '@/components/sync/messages/people';
import { useDraft } from '@/components/sync/messages/useDraft';
import { Switch } from '@/components/ui/switch';
import {
    EMPTY_DRAFT,
    labeledMessages,
    openThread,
    peopleIn,
    pointerAt,
    talkedWithLately,
    thingRows,
    threadFor,
    threadPeople,
    useMessagesBetween,
    useMessageThreads,
    useThingMessages,
    useThings,
    wallClock,
    type MessageThread,
    type Pointer,
    type ShownMessage,
    type Thing,
    type ThingMessage,
} from '@/lib/data';
import { cn } from '@/lib/utils';
import { Faces } from './Faces';

const PAGE = 50;
const NOBODY: ReadonlySet<string> = new Set();
const nothing = () => undefined;

/** Goes to a message where it was said. */
export type ShowMessage = (threadId: string, messageId: string) => void;

interface ThingMessagesProps {
    thing: Thing;
    people: People;
    isParent: boolean;
    outbox: Outbox;
    now: number;
    onShow: ShowMessage;
    onOpenThing: (pointer: Pointer) => void;
}

/** What is being said about a thing: its messages, from every conversation this person is in, for a page to draw over the box that adds one. */
export function useThingTalk({ thing, people, isParent, outbox, now, onShow, onOpenThing }: ThingMessagesProps): { count: number; messages: ReactNode } {
    const [withInside, setWithInside] = useState(true);
    const [withOverseen, setWithOverseen] = useState(false);
    const [limit, setLimit] = useState(PAGE);
    const { data } = useThingMessages(thing.address, { withInside, withOverseen: isParent && withOverseen, limit });
    const { data: threads } = useMessageThreads();
    const threadsById = useMemo(() => new Map(threads.map((thread) => [thread.id, thread])), [threads]);
    const said = useMemo<Array<ShownMessage & Pick<ThingMessage, 'between'>>>(() => [...data.messages, ...outbox.waitingAbout(thing.address, data.messages).map((message) => ({ ...message, between: null }))], [data.messages, outbox, thing.address]);
    const today = wallClock(new Date(now)).day;
    const rows = useMemo(() => thingRows(said, { today }), [said, today]);
    const labeled = useMemo(() => labeledMessages(said), [said]);
    const thingOf = useThings(useMemo(() => said.flatMap(({ about }) => about ?? []), [said]));
    const actions = useMemo<BubbleActions>(
        () => ({
            reply: nothing,
            edit: nothing,
            remove: nothing,
            point: nothing,
            details: nothing,
            react: nothing,
            acknowledge: nothing,
            goTo: nothing,
            filter: nothing,
            openThing: ({ about }) => about && onOpenThing(about),
            tryAgain: ({ id }) => outbox.tryAgain(id),
            discard: ({ id }) => outbox.discard(id),
        }),
        [onOpenThing, outbox]
    );
    const show = (message: ShownMessage) => onShow(message.threadId, message.id);
    const bubble = (message: ShownMessage, isFirst: boolean, isLast: boolean, about: Thing | null) => {
        const thread = threadsById.get(message.threadId);
        return thread ? (
            <MessageBubble
                key={message.id}
                message={message}
                isFirst={isFirst}
                isLast={isLast}
                thread={thread}
                people={people}
                isGroup
                now={now}
                canWrite={false}
                canEdit={false}
                canDelete={false}
                isPointedOut={false}
                about={about}
                onShow={show}
                actions={actions}
            />
        ) : null;
    };
    const option = (name: string, isOn: boolean, set: (isOn: boolean) => void) => (
        <label className="flex cursor-pointer items-center justify-between gap-3 px-4 text-[13px] text-[#1B1B1B]">
            {name}
            <Switch checked={isOn} onCheckedChange={set} aria-label={name} className="scale-90 data-[state=checked]:bg-[#2C6BED]" />
        </label>
    );

    const messages = (
        <section aria-label={`Messages about ${thing.name}`} data-testid="thing-messages" className="pb-3">
            <div className="space-y-2 pb-1">
                {data.inside > 0 ? option('Include everything in it', withInside, setWithInside) : null}
                {isParent && data.overseen > 0 ? option('Show conversations I’m not in', withOverseen, setWithOverseen) : null}
            </div>
            {data.total > data.messages.length ? (
                <button type="button" onClick={() => setLimit(limit + PAGE)} className="mx-auto my-2 block rounded-full px-3 py-1 text-[13px] font-medium text-[#2C6BED] outline-none hover:bg-[#F0F0F0] focus-visible:ring-2 focus-visible:ring-[#2C6BED]">
                    Show earlier messages
                </button>
            ) : null}
            {said.length === 0 ? <p className="px-6 py-6 text-center text-sm text-[#5E5E5E]">Nobody has said anything about this yet.</p> : null}
            {rows.map((row) => {
                switch (row.type) {
                    case 'day':
                        return (
                            <p key={row.key} className="mb-1 mt-4 text-center text-xs font-medium text-[#5E5E5E]">
                                {row.name}
                            </p>
                        );
                    case 'people':
                        return <Between key={row.key} thread={threadsById.get(row.threadId)} people={people} />;
                    case 'between':
                        return <Meanwhile key={row.key} threadId={row.threadId} count={row.count} after={row.after} before={row.before} draw={(message, isFirst, isLast) => bubble(message, isFirst, isLast, null)} />;
                    case 'event':
                        return null;
                    default:
                        // About the thing itself needs no saying here. About something in it does.
                        return bubble(row.message, row.isFirst, row.isLast, row.message.about && row.message.about.address !== thing.address && labeled.has(row.message.id) ? thingOf(row.message.about) : null);
                }
            })}
        </section>
    );
    return { count: data.total, messages };
}

/** Who the messages from here on are between: "You and Sam". */
function Between({ thread, people }: { thread: MessageThread | undefined; people: People }) {
    if (!thread) return null;
    return (
        <p className="mx-4 mb-1 mt-3 flex items-center gap-2 text-xs text-[#5E5E5E]">
            <span className="h-px flex-1 bg-[#E3E3E3]" aria-hidden />
            {threadPeople(thread, people.names, people.me)}
            <span className="h-px flex-1 bg-[#E3E3E3]" aria-hidden />
        </p>
    );
}

/** Messages about nothing that were written between two about this. They open in place. */
function Meanwhile({ threadId, count, after, before, draw }: { threadId: string; count: number; after: string; before: string; draw: (message: ShownMessage, isFirst: boolean, isLast: boolean) => ReactNode }) {
    const [isOpen, setOpen] = useState(false);
    const { data } = useMessagesBetween(isOpen ? threadId : '', after, before);
    return (
        <div className={cn(isOpen && 'my-2 border-y border-dashed border-[#D0D0D0] py-1')}>
            <button type="button" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)} className="mx-auto my-1 block rounded-full px-3 py-0.5 text-xs font-medium text-[#2C6BED] outline-none hover:bg-[#F0F0F0] focus-visible:ring-2 focus-visible:ring-[#2C6BED]">
                {isOpen ? 'Hide ' : ''}
                {count} message{count === 1 ? '' : 's'} in between
            </button>
            {isOpen ? data.map((message) => draw(message, true, true)) : null}
        </div>
    );
}

interface ThingBoxProps {
    thing: Thing;
    people: People;
    isParent: boolean;
    outbox: Outbox;
    attempt: (what: string, change: () => Promise<unknown>) => Promise<boolean>;
    onSent: () => void;
}

/**
 * Where a message about a thing is written, and who it goes to. The faces start as those it was last discussed with. It
 * goes on in the conversation those people have, or starts one.
 */
export function ThingBox({ thing, people, isParent, outbox, attempt, onSent }: ThingBoxProps) {
    const { me } = people;
    const [draft, setDraft] = useDraft(thing.address, me);
    const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
    const { data: threads } = useMessageThreads();
    const { data } = useThingMessages(thing.address, { withInside: true, withOverseen: false, limit: 1 });
    const last = threads.find(({ id }) => id === data.lastThreadId);
    const lastWith = useMemo(() => (last ? new Set(peopleIn(last).filter((id) => id !== me)) : NOBODY), [last, me]);
    const chosen = picked ?? lastWith;
    const ids = useMemo(() => talkedWithLately(threads, me, people.ids), [me, people.ids, threads]);
    const isMine = last?.membership && last.membership.memberRole !== 'watcher';

    const send = ({ body, files, importance }: Said): Promise<boolean> | void => {
        const to = new Set([me, ...Array.from(chosen)]);
        const go = (threadId: string) => {
            outbox.send({ threadId, body, files, importance, replyTo: null, about: pointerAt(thing) });
            setDraft(() => EMPTY_DRAFT);
            setPicked(chosen);
            onSent();
        };
        const theirs = threadFor(threads, to, people.names, isMine ? data.lastThreadId : null);
        if (theirs) return go(theirs.id);
        return attempt('Unable to start the conversation', async () => go(await openThread({ threadType: 'between', participantIds: Array.from(chosen) })));
    };

    return (
        <Composer
            people={people}
            isParent={isParent}
            text={draft.text}
            onText={(text) => setDraft(() => ({ text }))}
            to={<Faces ids={ids} chosen={chosen} onChange={setPicked} people={people} />}
            isToSomeone={chosen.size > 0}
            label={`Message about ${thing.name}`}
            onSend={send}
        />
    );
}
