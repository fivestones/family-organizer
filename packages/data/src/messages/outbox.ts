import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { newId } from '../powersync/current';
import { OfflineError } from '../powersync/server';
import type { Pointer } from '../things/address';
import { sendMessage } from './actions';
import type { Message, MessageFile, MessageFileInput, MessageImportance } from './types';

// Messages on their way. One is in its thread the moment it is sent, and stays there until the thread itself brings it.
// With no connection it waits, and goes by itself once there is one, in the order they were written, whichever page is
// open. The app may be closed meanwhile: what has not gone is kept on the device and taken up again when its writer has
// it open next. One the server would not take is kept too, to be tried again or deleted.

export interface OutgoingMessage<File> {
    threadId: string;
    body: string;
    files: readonly File[];
    importance: MessageImportance;
    replyTo: Message | null;
    /** What in the app it is about. */
    about: Pointer | null;
}

/** A message in a thread, and how it is doing when this device is still sending it: `later` is one that waits for a connection. */
export interface ShownMessage extends Message {
    sending?: 'waiting' | 'later' | 'failed';
}

/** A message that has not gone, as the device keeps it. */
export interface UnsentMessage<File> extends OutgoingMessage<File> {
    id: string;
    sentAt: string;
    /** The server would not take it. It is not tried again unless its writer asks. */
    isRefused?: boolean;
}

/** What differs between the website and the phone. The same object each time. */
export interface OutboxPlatform<File> {
    upload: (files: readonly File[]) => Promise<readonly MessageFileInput[]>;
    /** A file as the thread shows it from this device, until it comes from the server. */
    show: (file: File) => Pick<MessageFile, 'id' | 'name' | 'type' | 'url'> & Partial<MessageFile>;
    /** Where what someone has not sent is kept while the app is closed. */
    keep: {
        load: (memberId: string) => Promise<ReadonlyArray<UnsentMessage<File>>>;
        put: (memberId: string, message: UnsentMessage<File>) => Promise<void>;
        drop: (memberId: string, id: string) => Promise<void>;
    };
    /** Whether the device knows that it has no connection. */
    isOffline: () => boolean;
    /** Calls back when there may be a connection again. */
    onReturn: (tryNow: () => void) => () => void;
}

export interface Outbox<File> {
    send: (message: OutgoingMessage<File>) => void;
    tryAgain: (id: string) => void;
    discard: (id: string) => void;
    /** What is on its way in a thread, less what has arrived among the messages `held`. */
    waitingIn: (threadId: string, held: readonly Message[]) => ShownMessage[];
    /** The same for what is on its way about a thing, whichever conversation it is in. */
    waitingAbout: (address: string, held: readonly Message[]) => ShownMessage[];
}

interface Held<File> extends UnsentMessage<File> {
    /** `sent` is one the server has, which is not yet in the thread here. */
    state: 'waiting' | 'later' | 'failed' | 'sent';
}

/** Sent under the same nonce however often it is tried, a message is one message, and is known by it when it arrives. */
const nonceOf = (id: string, authorId: string) => `${authorId}:${id}`;

/** How long until it is tried again where nothing said that the connection is back, longer each time. */
const [FIRST_PAUSE_MS, LONGEST_PAUSE_MS] = [3_000, 60_000];

/** The server is restarting, taking no changes for now, or too busy, or it no longer knows this login. */
const LATER_STATUSES: ReadonlySet<number> = new Set([401, 408, 423, 425, 429, 502, 503, 504]);

/** Whether what went wrong may go by itself, as a lost connection does. `fetch` tells of one with a TypeError, on the web and on the phone. */
function isPassing(error: unknown): boolean {
    const status = (error as { status?: unknown } | null)?.status;
    return typeof status === 'number' ? LATER_STATUSES.has(status) : error instanceof OfflineError || error instanceof TypeError;
}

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

/** The messages `me` is sending on this device, between `start` and the end it answers with. `onRefused` hears why one could not be sent. */
export class MessageOutbox<File> {
    private held: ReadonlyArray<Held<File>> = [];
    private readonly listeners = new Set<() => void>();
    /** Files put up for a message that then could not be sent are not put up again. */
    private readonly putUp = new Map<string, readonly MessageFileInput[]>();
    /** The threads whose messages are going, one after the other, so that they arrive as they were written. */
    private readonly going = new Set<string>();
    private isOpen = false;
    private pause = FIRST_PAUSE_MS;
    /** The last thing kept or dropped on the device. */
    private kept: Promise<void> = Promise.resolve();
    private timer: ReturnType<typeof setTimeout> | undefined;

    constructor(
        private readonly me: string,
        private readonly platform: OutboxPlatform<File>,
        private readonly onRefused: (error: unknown) => void
    ) {}

    /** Takes up what was kept, and sends for as long as this person is on the device. */
    start = (): (() => void) => {
        this.isOpen = true;
        void this.platform.keep.load(this.me).then((kept) => {
            if (!this.isOpen) return;
            const here = new Set(this.held.map(({ id }) => id));
            // Whether one had gone when the app was closed is not known here. Sent again, it is still one.
            const more = kept.filter(({ id }) => !here.has(id)).map((one): Held<File> => ({ ...one, about: one.about ?? null, state: one.isRefused ? 'failed' : 'waiting' }));
            if (more.length > 0) this.set([...more, ...this.held].sort((left, right) => left.sentAt.localeCompare(right.sentAt)));
            this.goOn();
        });
        const stopListening = this.platform.onReturn(() => {
            this.pause = FIRST_PAUSE_MS;
            this.goOn();
        });
        this.goOn();
        return () => {
            this.isOpen = false;
            clearTimeout(this.timer);
            stopListening();
        };
    };

    subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    };

    getSnapshot = (): ReadonlyArray<Held<File>> => this.held;

    send = (message: OutgoingMessage<File>): void => {
        const one: UnsentMessage<File> = { ...message, id: newId(), sentAt: new Date().toISOString() };
        this.set([...this.held, { ...one, state: 'waiting' }]);
        this.keep(one);
        void this.empty(message.threadId);
    };

    tryAgain = (id: string): void => {
        const one = this.held.find((each) => each.id === id && each.state !== 'sent');
        if (!one) return;
        this.change(id, { state: 'waiting', isRefused: false });
        void this.empty(one.threadId);
    };

    discard = (id: string): void => {
        this.putUp.delete(id);
        this.set(this.held.filter((one) => one.id !== id));
        this.inTurn(() => this.platform.keep.drop(this.me, id));
    };

    waitingIn = (threadId: string, there: readonly Message[]): ShownMessage[] => this.waiting((one) => one.threadId === threadId, there);
    waitingAbout = (address: string, there: readonly Message[]): ShownMessage[] => this.waiting(({ about }) => about?.address === address, there);

    private waiting(isWanted: (one: Held<File>) => boolean, there: readonly Message[]): ShownMessage[] {
        const nonces = new Set(there.map(({ clientNonce }) => clientNonce));
        const hasArrived = ({ id }: Held<File>) => nonces.has(nonceOf(id, this.me));
        // From here on it is the thread's own. Held any longer, it would be back once the thread's newest are others.
        const arrived = this.held.filter((one) => one.state === 'sent' && hasArrived(one));
        if (arrived.length > 0) queueMicrotask(() => this.set(this.held.filter((one) => !arrived.some(({ id }) => id === one.id))));
        return this.held
            .filter((one) => isWanted(one) && !hasArrived(one))
            .map(({ id, threadId, body, importance, replyTo, about, sentAt, state, files }) => ({
                id,
                threadId,
                authorId: this.me,
                body,
                importance,
                isSystem: false,
                replyToId: replyTo?.id ?? null,
                replyTo,
                clientNonce: nonceOf(id, this.me),
                createdAt: sentAt,
                updatedAt: null,
                editedAt: null,
                editableUntil: null,
                deletedAt: null,
                removedBy: null,
                removedReason: null,
                about,
                attachments: files.map((file) => ({ ...NOT_KNOWN, ...this.platform.show(file) })),
                reactions: [],
                acknowledgements: [],
                sending: state === 'sent' ? 'waiting' : state,
            }));
    }

    private set(held: ReadonlyArray<Held<File>>): void {
        this.held = held;
        for (const listener of Array.from(this.listeners)) listener();
    }

    private change(id: string, change: Partial<Held<File>>): void {
        this.set(this.held.map((one) => (one.id === id ? { ...one, ...change } : one)));
    }

    private keep({ id, sentAt, threadId, body, files, importance, replyTo, about, isRefused }: UnsentMessage<File>): void {
        this.inTurn(() => this.platform.keep.put(this.me, { id, sentAt, threadId, body, files, importance, replyTo, about, ...(isRefused ? { isRefused } : {}) }));
    }

    /** One after the other: a message deleted while its files are still being kept is not kept after all. */
    private inTurn(work: () => Promise<void>): void {
        this.kept = this.kept.then(work).catch(() => undefined);
    }

    /** Sends whatever waits, in every thread. */
    private goOn(): void {
        clearTimeout(this.timer);
        const threads = this.held.filter(({ state }) => state === 'waiting' || state === 'later').map(({ threadId }) => threadId);
        for (const threadId of Array.from(new Set(threads))) void this.empty(threadId);
    }

    /** Sends what waits in a thread, the oldest first. Where one has to wait, so do those after it. */
    private async empty(threadId: string): Promise<void> {
        if (this.going.has(threadId)) return;
        this.going.add(threadId);
        try {
            for (;;) {
                const one = this.held.find((each) => each.threadId === threadId && (each.state === 'waiting' || each.state === 'later'));
                if (!one || !this.isOpen) return;
                try {
                    await this.deliver(one);
                } catch (error) {
                    // Whoever wrote it is no longer on the device. It is kept for when they are.
                    if (!this.isOpen) return;
                    if (isPassing(error) || this.platform.isOffline()) {
                        this.set(this.held.map((each) => (each.threadId === threadId && each.state === 'waiting' ? { ...each, state: 'later' } : each)));
                        this.goOnLater();
                        return;
                    }
                    if (this.held.some(({ id }) => id === one.id)) {
                        this.change(one.id, { state: 'failed', isRefused: true });
                        this.keep({ ...one, isRefused: true });
                        this.onRefused(error);
                    }
                }
            }
        } finally {
            this.going.delete(threadId);
        }
    }

    private async deliver(one: Held<File>): Promise<void> {
        const { id, threadId, body, importance, replyTo, about, sentAt, files } = one;
        if (files.length > 0 && !this.putUp.has(id)) this.putUp.set(id, await this.platform.upload(files));
        // What is asked of the server is asked as whoever is on the device, who may be someone else by now.
        if (!this.isOpen || !this.held.some((each) => each.id === id)) return;
        await sendMessage({ threadId, body, attachments: this.putUp.get(id) ?? [], replyToMessageId: replyTo?.id ?? null, about, importance, clientNonce: nonceOf(id, this.me), clientTimestamp: sentAt });
        this.pause = FIRST_PAUSE_MS;
        this.putUp.delete(id);
        this.change(id, { state: 'sent' });
        this.inTurn(() => this.platform.keep.drop(this.me, id));
    }

    private goOnLater(): void {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.goOn(), this.pause);
        this.pause = Math.min(LONGEST_PAUSE_MS, this.pause * 2);
    }
}

/** Sends what `me` writes for as long as they are on the device. The frame calls it, so that it goes on whichever page is open. */
export function useOutbox<File>(me: string | null, platform: OutboxPlatform<File>, onRefused: (error: unknown) => void): Outbox<File> | null {
    const outbox = useMemo(() => (me ? new MessageOutbox(me, platform, onRefused) : null), [me, onRefused, platform]);
    useEffect(() => outbox?.start(), [outbox]);
    const held = useSyncExternalStore(outbox?.subscribe ?? NOTHING.subscribe, outbox?.getSnapshot ?? NOTHING.getSnapshot, NOTHING.getSnapshot);
    // Another object each time something of it is another, for whoever draws a thread from it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return useMemo(() => outbox && { send: outbox.send, tryAgain: outbox.tryAgain, discard: outbox.discard, waitingIn: outbox.waitingIn, waitingAbout: outbox.waitingAbout }, [held, outbox]);
}

const NONE: never[] = [];
const NOTHING = { subscribe: () => () => undefined, getSnapshot: () => NONE };
