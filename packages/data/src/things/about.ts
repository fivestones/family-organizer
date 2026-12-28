import { useMemo } from 'react';
import { dayName } from '../chores/family-day';
import { currentDevice } from '../powersync/current';
import { useLiveRead } from '../powersync/live';
import type { ClientDatabase } from '../powersync/schema';
import { all, sqlFor, type Reader } from '../powersync/sql';
import type { QueryResult, ReadOptions } from '../query-result';
import { MESSAGE_TABLES, NOTHING_SAID, readMessages, toMessages, type RawMessages } from '../messages/reads';
import type { Message } from '../messages/types';
import { readAddress, type Address, type Pointer } from './address';
import { describeThing, inFull, type Thing } from './describe';
import { toPointer } from './pointer';
import { NO_THINGS, readThings, THING_TABLES, toThingRows, type RawThings } from './rows';
import { NO_STANDING, readStanding, STANDING_TABLES, toStanding, type RawStanding } from './standing';
import type { ThingRows } from './ways-up';

// What has been said about the things in the app, from every conversation, and what each conversation has been about.

type MessageRow = ClientDatabase['messages'];

/** A message as far as what it is about goes. */
export type PointingRow = Pick<MessageRow, 'id' | 'thread_id' | 'author_id' | 'created_at' | 'about' | 'about_name' | 'about_within'>;

/** Everything said, less what was deleted and what only says what was done. */
export const saidIn = () =>
    sqlFor.selectFrom('messages').select(['id', 'thread_id', 'author_id', 'created_at', 'about', 'about_name', 'about_within']).where('deleted_at', 'is', null).where('is_system', '=', 0);

/** Everything said about something, oldest first. */
const readPointing = (reader: Reader) => all<PointingRow>(reader, saidIn().where('about', 'is not', null).orderBy('created_at').orderBy('id'));

/** The conversations someone is in. */
const readOwnThreads = async (reader: Reader, memberId: string | null): Promise<ReadonlySet<string>> => {
    const rows = memberId ? await all<{ thread_id: string | null }>(reader, sqlFor.selectFrom('message_thread_members').select('thread_id').where('family_member_id', '=', memberId)) : [];
    return new Set(rows.flatMap(({ thread_id }) => thread_id ?? []));
};

/** The things these messages are about as they are now, by address. What a deleted one was in is what the latest message says. */
export async function readPointedAt(reader: Reader, rows: readonly PointingRow[]): Promise<{ things: ReadonlyMap<string, Thing>; raw: ThingRows }> {
    const pointers = new Map<string, Pointer>();
    for (const row of rows) {
        const pointer = toPointer(row);
        if (pointer) pointers.set(pointer.address, pointer);
    }
    const raw = toThingRows(await readThings(reader, Array.from(pointers.values()).flatMap(({ address, within }) => [address, ...within])));
    return { things: new Map(Array.from(pointers, ([address, pointer]) => [address, describeThing(pointer, raw)])), raw };
}

/** Whether a thing is another, or in it. */
export const isIn = (thing: Thing, address: string): boolean => thing.address === address || (thing.within as readonly string[]).includes(address);

export interface ThingMessage extends Message {
    /** How many messages about nothing were written between this one and the last about the same in its conversation, and after when. */
    between: { count: number; after: string } | null;
}

export interface ThingMessages {
    /** The latest of them, oldest first. */
    messages: ThingMessage[];
    /** How many there are, and how many of those are about something in it and not about the thing itself. */
    total: number;
    inside: number;
    /** How many more there are in conversations this person is not in. */
    overseen: number;
    /** The conversation of this person's own it was last discussed in. */
    lastThreadId: string | null;
}

export interface ThingMessagesOptions {
    /** Whether messages about something in it count. */
    withInside: boolean;
    /** For a parent: whether to show conversations they are not in. */
    withOverseen: boolean;
    limit: number;
}

interface RawThingMessages extends Omit<ThingMessages, 'messages'> {
    said: RawMessages;
    between: Record<string, { count: number; after: string }>;
}

const NO_THING_MESSAGES: ThingMessages = { messages: [], total: 0, inside: 0, overseen: 0, lastThreadId: null };

export async function readThingMessages(reader: Reader, address: string, me: string | null, { withInside, withOverseen, limit }: ThingMessagesOptions): Promise<RawThingMessages> {
    const pointing = await readPointing(reader);
    const own = await readOwnThreads(reader, me);
    const { things } = await readPointedAt(reader, pointing);
    const about = pointing.filter((row) => isIn(things.get(row.about!)!, address));
    const mine = about.filter(({ thread_id }) => own.has(thread_id ?? ''));
    const seen = withOverseen ? about : mine;
    const itself = seen.filter((row) => row.about === address);
    const shown = (withInside ? seen : itself).slice(-limit);
    return {
        said: await readMessages(reader, shown.map(({ id }) => id)),
        between: await readBetween(reader, shown),
        total: (withInside ? seen : itself).length,
        inside: seen.length - itself.length,
        overseen: about.length - mine.length,
        lastThreadId: mine[mine.length - 1]?.thread_id ?? null,
    };
}

/** For each message, how many about nothing were written since the one before it in the same conversation. */
async function readBetween(reader: Reader, shown: readonly PointingRow[]): Promise<RawThingMessages['between']> {
    const threads = new Map<string, PointingRow[]>();
    for (const row of shown) if (row.thread_id) threads.set(row.thread_id, [...(threads.get(row.thread_id) ?? []), row]);
    const between: RawThingMessages['between'] = {};
    for (const [threadId, rows] of Array.from(threads)) {
        if (rows.length < 2) continue;
        const [from, to] = [rows[0]?.created_at ?? '', rows.at(-1)?.created_at ?? ''];
        const others = await all<{ created_at: string | null }>(
            reader,
            sqlFor.selectFrom('messages').select('created_at').where('thread_id', '=', threadId).where('about', 'is', null).where('deleted_at', 'is', null).where('is_system', '=', 0).where('created_at', '>', from).where('created_at', '<', to).orderBy('created_at')
        );
        let next = 0;
        rows.forEach(({ id, created_at }, index) => {
            let count = 0;
            for (; next < others.length && (others[next]?.created_at ?? '') < (created_at ?? ''); next += 1) count += 1;
            if (index > 0 && count > 0) between[id] = { count, after: rows[index - 1]?.created_at ?? '' };
        });
    }
    return between;
}

const toThingMessages = ({ said, between, ...rest }: RawThingMessages): ThingMessages => ({ ...rest, messages: toMessages(said).map((message) => ({ ...message, between: between[message.id] ?? null })) });

const EVERY_TABLE = [...MESSAGE_TABLES, 'message_thread_members', ...THING_TABLES] as const;
const POINTING_TABLES = ['messages', 'message_thread_members', ...THING_TABLES] as const;

/** Live. What has been said about a thing, from every conversation this person is in, oldest first. */
export function useThingMessages(address: string, { withInside, withOverseen, limit }: ThingMessagesOptions, options?: ReadOptions): QueryResult<ThingMessages> {
    const device = currentDevice();
    const me = device.principal.familyMemberId ?? null;
    return useLiveRead(device.db, EVERY_TABLE, (reader) => readThingMessages(reader, address, me, { withInside, withOverseen, limit }), toThingMessages, NO_THING_MESSAGES, [address, me, withInside, withOverseen, limit], options);
}

export async function readMessagesBetween(reader: Reader, threadId: string, after: string, before: string): Promise<RawMessages> {
    const rows = await all<{ id: string }>(
        reader,
        sqlFor.selectFrom('messages').select('id').where('thread_id', '=', threadId).where('about', 'is', null).where('deleted_at', 'is', null).where('is_system', '=', 0).where('created_at', '>', after).where('created_at', '<', before).orderBy('created_at').orderBy('id')
    );
    return readMessages(reader, rows.map(({ id }) => id));
}

const NO_MESSAGES: Message[] = [];

/** Live. What was said about nothing in a conversation between two moments. */
export function useMessagesBetween(threadId: string, after: string, before: string): QueryResult<Message[]> {
    return useLiveRead(currentDevice().db, MESSAGE_TABLES, (reader) => (threadId ? readMessagesBetween(reader, threadId, after, before) : Promise.resolve(NOTHING_SAID)), toMessages, NO_MESSAGES, [threadId, after, before]);
}

/** How many messages this person can see in their own conversations about each thing, with those about anything in it. */
export async function readDiscussedCounts(reader: Reader, me: string | null): Promise<Array<[string, number]>> {
    const own = await readOwnThreads(reader, me);
    const pointing = own.size > 0 ? (await readPointing(reader)).filter(({ thread_id }) => own.has(thread_id ?? '')) : [];
    const { things } = await readPointedAt(reader, pointing);
    const counts = new Map<string, number>();
    for (const { about } of pointing) for (const address of [about!, ...things.get(about!)!.within]) counts.set(address, (counts.get(address) ?? 0) + 1);
    return Array.from(counts);
}

const NOT_DISCUSSED: ReadonlyMap<string, number> = new Map();

/** Live. How many messages there are about each thing, for the rows of a list. One nobody has spoken of is not in it. */
export function useDiscussedCounts(options?: ReadOptions): QueryResult<ReadonlyMap<string, number>> {
    const device = currentDevice();
    const me = device.principal.familyMemberId ?? null;
    return useLiveRead(device.db, POINTING_TABLES, (reader) => readDiscussedCounts(reader, me), (counts): ReadonlyMap<string, number> => new Map(counts), NOT_DISCUSSED, [me], options);
}

export interface Discussed {
    /** What a conversation has been about, the latest first. */
    lately: Pointer[];
    /** The one thing all of it is about, if it is. */
    only: Pointer | null;
}

export const readDiscussed = (reader: Reader, threadId: string) =>
    all<Pick<MessageRow, 'about' | 'about_name' | 'about_within'> & { at: string | null }>(
        reader,
        // SQLite gives the other columns from the row that has the latest date.
        sqlFor
            .selectFrom('messages')
            .select(['about', 'about_name', 'about_within', (each) => each.fn.max('created_at').as('at')])
            .where('thread_id', '=', threadId)
            .where('deleted_at', 'is', null)
            .where('is_system', '=', 0)
            .groupBy('about')
            .orderBy('at', 'desc')
    );

export function toDiscussed(rows: Awaited<ReturnType<typeof readDiscussed>>): Discussed {
    const lately = rows.flatMap((row) => toPointer(row) ?? []);
    return { lately, only: rows.length === 1 ? lately[0] ?? null : null };
}

const NOTHING_DISCUSSED: Discussed = { lately: [], only: null };

/** Live. What a conversation has been about. */
export function useDiscussed(threadId: string): QueryResult<Discussed> {
    return useLiveRead(currentDevice().db, ['messages'], (reader) => readDiscussed(reader, threadId), toDiscussed, NOTHING_DISCUSSED, [threadId]);
}

/** The tables a label is drawn from. */
export const LABEL_TABLES = [...THING_TABLES, ...STANDING_TABLES] as const;

/** Live. These things as they are now, by address. Until the device has read one, it is what the pointer says. The same thing is the same object until something changes. */
export function useThings(pointers: readonly Pointer[]): (pointer: Pointer) => Thing {
    const addresses = Array.from(new Set(pointers.flatMap(({ address, within }) => [address, ...within]))).filter((address) => readAddress(address)).sort();
    const { data, isLoading } = useLiveRead(currentDevice().db, LABEL_TABLES, (reader) => readLabels(reader, addresses), (raw) => ({ rows: toLabelRows(raw), read: new Set<string>(raw.addresses) }), NOT_READ, [addresses.join()]);
    return useMemo(() => {
        const described = new Map<string, Thing>();
        return (pointer) => {
            const key = [pointer.address, pointer.name, ...pointer.within].join('\n');
            const thing = described.get(key) ?? (!isLoading && data.read.has(pointer.address) ? describeThing(pointer, data.rows) : stillUnread(pointer));
            described.set(key, thing);
            return thing;
        };
    }, [data, isLoading]);
}

interface RawLabels {
    addresses: string[];
    things: RawThings;
    standing: RawStanding;
}

/** Things, with how each of them that is a chore stands. */
export const readLabels = async (reader: Reader, addresses: string[]): Promise<RawLabels> => ({ addresses, things: await readThings(reader, addresses), standing: await readStanding(reader, addresses) });
export const toLabelRows = ({ addresses, things, standing }: RawLabels): ThingRows => ({ ...toThingRows(things), standing: toStanding(standing, addresses) });

const NOT_READ: { rows: ThingRows; read: ReadonlySet<string> } = { rows: toLabelRows({ addresses: [], things: NO_THINGS, standing: NO_STANDING }), read: new Set() };

/** What a pointer says by itself. */
function stillUnread({ address, name, within }: Pointer): Thing {
    const read = readAddress(address);
    return { address, kind: read?.kind ?? null, id: read?.id ?? '', day: read?.day, name, inFull: inFull(name, read?.day), under: read?.day ? dayName(read.day, 'short') : '', isDeleted: false, opens: read !== null, goThere: '', ways: [], within: within as readonly Address[], everyTime: null };
}
