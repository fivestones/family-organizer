import type { Pointer } from '../things/address';
import type { Message } from './types';

// What the next message starts out being about (docs/discuss-anything.md, "When the next message keeps the pointer").

/** Seen or written within this long, a message is still what is being talked about. */
export const JUST_SEEN_MS = 30 * 60_000;

export interface NextPointer {
    /** What the message will be about, until its writer says otherwise. */
    pointer: Pointer | null;
    /** What was talked about lately, to point at with a tap, where nothing was chosen. */
    offered: Pointer[];
}

interface Situation {
    /** The latest messages, oldest first. */
    messages: readonly Message[];
    replyTo: Message | null;
    /** What this conversation has been about, the latest first, and the one thing it is all about, if it is. */
    lately: readonly Pointer[];
    only: Pointer | null;
    me: string;
    /** When this person last had something new to read here, and what they first saw then. */
    lastReadAt: string | null;
    seenTogether: ReadonlySet<string>;
    now: number;
}

/** How many of the things talked about lately are offered. */
const OFFERED = 3;

const distinct = (pointers: readonly (Pointer | null)[]): Pointer[] => {
    const found = new Map<string, Pointer>();
    for (const pointer of pointers) if (pointer && !found.has(pointer.address)) found.set(pointer.address, pointer);
    return Array.from(found.values());
};

export function pointerForNext({ messages, replyTo, lately, only, me, lastReadAt, seenTogether, now }: Situation): NextPointer {
    const settled = (pointer: Pointer): NextPointer => ({ pointer, offered: [] });
    if (replyTo) return replyTo.about ? settled(replyTo.about) : { pointer: null, offered: lately.slice(0, OFFERED) };
    if (only) return settled(only);

    const said = messages.filter(({ isSystem, deletedAt }) => !isSystem && !deletedAt);
    const last = said[said.length - 1];
    const isUnread = ({ authorId, createdAt }: Message) => authorId !== me && (lastReadAt === null || createdAt > lastReadAt);
    // Those waiting to be read now were first seen together, and so were those read together a moment ago.
    const unread = said.filter(isUnread);
    const together = unread.length > 0 ? unread : said.filter(({ id }) => seenTogether.has(id));
    const isAnswered = last?.authorId === me;
    const asked = isAnswered ? [] : distinct(together.map(({ about }) => about).reverse());

    if (last?.about && asked.length < 2) {
        const seenAt = isAnswered ? Date.parse(last.createdAt) : isUnread(last) ? now : Date.parse(lastReadAt!);
        if (now - seenAt <= JUST_SEEN_MS) return settled(last.about);
    }
    return { pointer: null, offered: distinct([...asked, ...lately]).slice(0, Math.max(OFFERED, asked.length)) };
}

// What someone first saw at one time in each conversation. It is lost when the app closes, and then the last message decides.
const seen = new Map<string, ReadonlySet<string>>();
const NONE: ReadonlySet<string> = new Set();
const placeOf = (me: string, threadId: string) => `${me}:${threadId}`;

/** Notes what `me` is seeing for the first time in a thread, as it is marked read. */
export function seeTogether(me: string, threadId: string, messages: readonly Message[], lastReadAt: string | null): void {
    const fresh = messages.filter(({ authorId, createdAt, isSystem }) => authorId !== me && !isSystem && (lastReadAt === null || createdAt > lastReadAt));
    if (fresh.length > 0) seen.set(placeOf(me, threadId), new Set(fresh.map(({ id }) => id)));
}

export const seenTogether = (me: string, threadId: string): ReadonlySet<string> => seen.get(placeOf(me, threadId)) ?? NONE;
