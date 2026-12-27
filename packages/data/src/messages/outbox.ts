import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { newId } from '../powersync/current';
import { sendMessage } from './actions';
import type { Message, MessageFile, MessageFileInput, MessageImportance } from './types';

// Messages on their way. One is in its thread the moment it is sent, stays there until the thread itself brings it, and
// when it could not be sent keeps what was written, to be tried again. One that has not gone when the app is closed is
// still there when it opens, where the device is given a place to keep it.

export interface OutgoingMessage<File> {
    threadId: string;
    body: string;
    files: readonly File[];
    importance: MessageImportance;
    replyTo: Message | null;
}

/** A message in a thread, and how it is doing when this device is still sending it. */
export interface ShownMessage extends Message {
    sending?: 'waiting' | 'failed';
}

/** What differs between the website and the phone. The same object each time. */
export interface OutboxFiles<File> {
    upload: (files: readonly File[]) => Promise<readonly MessageFileInput[]>;
    /** A file as the thread shows it from this device, until it comes from the server. */
    show: (file: File) => Pick<MessageFile, 'id' | 'name' | 'type' | 'url'> & Partial<MessageFile>;
    /** Where what someone has not sent is kept while the app is closed. */
    keep?: { load: (memberId: string) => Promise<ReadonlyArray<UnsentMessage<File>>>; save: (memberId: string, unsent: ReadonlyArray<UnsentMessage<File>>) => void };
}

export interface UnsentMessage<File> extends OutgoingMessage<File> {
    id: string;
    sentAt: string;
}

export interface Outbox<File> {
    send: (message: OutgoingMessage<File>) => void;
    tryAgain: (id: string) => void;
    discard: (id: string) => void;
    /** What is on its way in a thread, less what has arrived among the messages `held`. */
    waitingIn: (threadId: string, held: readonly Message[]) => ShownMessage[];
}

interface Waiting<File> extends UnsentMessage<File> {
    /** `sent` is one the server has, which is not yet in the thread here. */
    state: 'waiting' | 'sent' | 'failed';
}

/** Sent under the same nonce however often it is tried, a message is one message, and is known by it when it arrives. */
const nonceOf = (id: string, authorId: string) => `${authorId}:${id}`;

const NOT_KNOWN: Omit<MessageFile, 'id' | 'name' | 'type' | 'url'> = {
    kind: null,
    sizeBytes: null,
    width: null,
    height: null,
    durationSec: null,
    thumbnailUrl: null,
    thumbnailWidth: null,
    thumbnailHeight: null,
    blurhash: null,
    waveformPeaks: null,
};

/** The messages `me` is sending. `onFailed` hears why one could not be sent. */
export function useOutbox<File>(me: string, files: OutboxFiles<File>, onFailed: (error: unknown) => void): Outbox<File> {
    const [waiting, setWaiting] = useState<Array<Waiting<File>>>([]);
    // Files put up for a message that then could not be sent are not put up again.
    const putUp = useRef(new Map<string, readonly MessageFileInput[]>());
    const latest = useRef({ files, onFailed, waiting });
    latest.current = { files, onFailed, waiting };

    const { keep } = files;
    const isLoaded = useRef(false);
    useEffect(() => {
        if (!keep) return undefined;
        let isCurrent = true;
        void keep.load(me).then((kept) => {
            if (!isCurrent) return;
            isLoaded.current = true;
            // The app was closed on these, so whether they went is not known here. Tried again, one that did is still one.
            setWaiting((all) => [...kept.map((one) => ({ ...one, state: 'failed' as const })), ...all]);
        });
        return () => {
            isCurrent = false;
        };
    }, [keep, me]);
    useEffect(() => {
        if (!keep || !isLoaded.current) return;
        const unsent = waiting.filter(({ state }) => state !== 'sent');
        keep.save(me, unsent.map(({ state: _state, ...one }) => one));
    }, [keep, me, waiting]);

    const setState = useCallback((id: string, state: Waiting<File>['state']) => setWaiting((all) => all.map((one) => (one.id === id ? { ...one, state } : one))), []);

    const deliver = useCallback(
        async (one: Waiting<File>) => {
            const { id, threadId, body, importance, replyTo, sentAt } = one;
            try {
                if (one.files.length > 0 && !putUp.current.has(id)) putUp.current.set(id, await latest.current.files.upload(one.files));
                await sendMessage({ threadId, body, attachments: putUp.current.get(id) ?? [], replyToMessageId: replyTo?.id ?? null, importance, clientNonce: nonceOf(id, me), clientTimestamp: sentAt });
                putUp.current.delete(id);
                setState(id, 'sent');
            } catch (error) {
                setState(id, 'failed');
                latest.current.onFailed(error);
            }
        },
        [me, setState]
    );

    return useMemo(
        () => ({
            send: (message) => {
                const one: Waiting<File> = { ...message, id: newId(), sentAt: new Date().toISOString(), state: 'waiting' };
                setWaiting((all) => [...all, one]);
                void deliver(one);
            },
            tryAgain: (id) => {
                const one = latest.current.waiting.find((each) => each.id === id && each.state === 'failed');
                if (!one) return;
                setState(id, 'waiting');
                void deliver(one);
            },
            discard: (id) => {
                putUp.current.delete(id);
                setWaiting((all) => all.filter((one) => one.id !== id));
            },
            waitingIn: (threadId, held) => {
                const arrived = new Set(held.map(({ clientNonce }) => clientNonce));
                return waiting
                    .filter((one) => one.threadId === threadId && !arrived.has(nonceOf(one.id, me)))
                    .map(({ id, body, importance, replyTo, sentAt, state, files: sent }) => ({
                        id,
                        threadId,
                        authorId: me,
                        body,
                        importance,
                        isSystem: false,
                        replyToId: replyTo?.id ?? null,
                        replyTo,
                        clientNonce: nonceOf(id, me),
                        createdAt: sentAt,
                        updatedAt: null,
                        editedAt: null,
                        editableUntil: null,
                        deletedAt: null,
                        removedBy: null,
                        removedReason: null,
                        attachments: sent.map((file) => ({ ...NOT_KNOWN, ...latest.current.files.show(file) })),
                        reactions: [],
                        acknowledgements: [],
                        sending: state === 'failed' ? 'failed' : 'waiting',
                    }));
            },
        }),
        [deliver, me, setState, waiting]
    );
}
