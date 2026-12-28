'use client';

import { useLayoutEffect, useMemo, useState } from 'react';
import { ThingPicker } from '@/components/sync/things/ThingPicker';
import {
    aboutDraft,
    answerWith,
    EMPTY_DRAFT,
    peopleIn,
    pointDraft,
    pointerAt,
    pointerForNext,
    seenTogether,
    useDiscussed,
    useMessage,
    useThings,
    writeIn,
    type MessageThread,
    type Pointer,
    type ShownMessage,
} from '@/lib/data';
import { Composer, type Said } from './Composer';
import type { Outgoing } from './outbox';
import type { People } from './people';
import { useDraft } from './useDraft';

/** Someone chose to answer a message. A new one each time, so that the same message can be answered again. */
export interface Answering {
    message: ShownMessage;
}

interface MessageBoxProps {
    thread: MessageThread;
    /** What the conversation shows, with what is on its way. */
    shown: readonly ShownMessage[];
    people: People;
    isParent: boolean;
    now: number;
    answering: Answering | null;
    editing: ShownMessage | null;
    onEndEdit: () => void;
    onSaveEdit: (message: ShownMessage, body: string) => Promise<boolean>;
    onOpenThing: (pointer: Pointer) => void;
    onSend: (message: Outgoing) => void;
    onTyping: (isTyping: boolean) => void;
}

/**
 * Where a message in a conversation is written. It works out what the message will be about until its writer says
 * otherwise, and what is typed is drawn here alone, without the conversation over it.
 */
export function MessageBox({ thread, shown, people, isParent, now, answering, editing, onEndEdit, onSaveEdit, onOpenThing, onSend, onTyping }: MessageBoxProps) {
    const { me } = people;
    const [draft, setDraft] = useDraft(thread.id, me);
    const [isPicking, setPicking] = useState(false);
    const { data: discussed } = useDiscussed(thread.id);
    // The one that was kept with the draft may be further back than what is shown.
    const { data: kept } = useMessage(draft.replyToId ?? null);
    const replyTo = !draft.replyToId ? null : answering?.message.id === draft.replyToId ? answering.message : kept?.id === draft.replyToId ? kept : null;

    // Before anything else can happen, so that an Enter pressed right after Reply is sent as an answer.
    useLayoutEffect(() => {
        if (answering) setDraft((current) => answerWith(current, answering.message.id));
    }, [answering, setDraft]);

    const next = useMemo(
        () => pointerForNext({ messages: shown, replyTo, ...discussed, me, lastReadAt: thread.membership?.lastReadAt ?? null, seenTogether: seenTogether(me, thread.id), now }),
        [discussed, me, now, replyTo, shown, thread.id, thread.membership?.lastReadAt]
    );
    const { pointer, offered } = aboutDraft(draft, next, discussed.lately);
    const thingOf = useThings(pointer ? [pointer] : offered);
    const thing = pointer && thingOf(pointer);

    const send = ({ body, files, importance }: Said) => {
        onSend({ threadId: thread.id, body, files, importance, replyTo, about: thing && pointerAt(thing) });
        setDraft(() => EMPTY_DRAFT);
    };

    return (
        <>
            <Composer
                people={people}
                isParent={isParent}
                text={draft.text}
                onText={(text) => setDraft((current) => writeIn(current, text, pointer))}
                pointing={{
                    thing,
                    offered: pointer ? [] : offered.map(thingOf).filter(({ opens }) => opens),
                    onPoint: (about) => setDraft((current) => pointDraft(current, about)),
                    onOpen: ({ address, name, within }) => onOpenThing({ address, name, within }),
                    onPick: () => setPicking(true),
                }}
                replyTo={replyTo}
                onEndReply={() => setDraft((current) => answerWith(current, null))}
                editing={editing}
                onEndEdit={onEndEdit}
                onSaveEdit={onSaveEdit}
                onSend={send}
                onTyping={onTyping}
            />
            {isPicking ? (
                <ThingPicker
                    title="Something in the app"
                    threadId={thread.id}
                    people={[...peopleIn(thread).filter((id) => id !== me), me]}
                    onPick={(about) => {
                        setDraft((current) => pointDraft(current, about));
                        setPicking(false);
                    }}
                    onClose={() => setPicking(false)}
                />
            ) : null}
        </>
    );
}
