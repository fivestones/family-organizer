import { currentDevice } from '../powersync/current';
import { useLiveRead } from '../powersync/live';
import type { ClientDatabase } from '../powersync/schema';
import { all, flag, fromJson, sqlFor, type Reader } from '../powersync/sql';
import type { QueryResult, ReadOptions } from '../query-result';
import { toPointer } from '../things/pointer';
import type { Message, MessageAcknowledgement, MessageFile, MessageImportance, MessageMemberRole, MessageNotificationLevel, MessageReplyTarget, MessageThread, MessageThreadType, ThreadMember } from './types';

// The threads a device has, each with who is in it, and the messages of one thread with their files, reactions
// and acknowledgements. Flat reads at one moment, put together here.

type ThreadRow = ClientDatabase['message_threads'];
type MemberRow = ClientDatabase['message_thread_members'];
type MessageRow = ClientDatabase['messages'];
type FileRow = ClientDatabase['message_attachments'];
type ReactionRow = ClientDatabase['message_reactions'];
type AckRow = ClientDatabase['message_acknowledgements'];

const THREAD_TYPES: readonly MessageThreadType[] = ['family', 'parents_only', 'direct', 'group'];
const IMPORTANCE: readonly MessageImportance[] = ['normal', 'urgent', 'announcement', 'needs_ack'];
const LEVELS: readonly MessageNotificationLevel[] = ['all', 'mentions', 'mute', 'watch'];
const ROLES: readonly MessageMemberRole[] = ['member', 'owner', 'watcher'];
const oneOf = <T extends string>(values: readonly T[], value: string | null, fallback: T): T => (values.includes(value as T) ? (value as T) : fallback);

function toMember(row: MemberRow): ThreadMember {
    return {
        threadId: row.thread_id ?? '',
        familyMemberId: row.family_member_id ?? '',
        memberRole: oneOf(ROLES, row.member_role, 'member'),
        notificationLevel: oneOf(LEVELS, row.notification_level, 'all'),
        isArchived: flag(row.is_archived),
        pinnedAt: row.pinned_at,
        joinedAt: row.joined_at,
        lastReadAt: row.last_read_at,
        lastReadMessageId: row.last_read_message_id,
    };
}

export interface RawThreads {
    threads: ThreadRow[];
    members: MemberRow[];
    /** When each person last said something urgent in each thread, and when they last did something to it. */
    marked: Array<{ thread_id: string | null; author_id: string | null; is_system: number | null; at: string | null }>;
}

export async function readThreads(reader: Reader): Promise<RawThreads> {
    return {
        threads: await all<ThreadRow>(reader, sqlFor.selectFrom('message_threads').selectAll().orderBy('latest_message_at', 'desc').orderBy('id')),
        members: await all<MemberRow>(reader, sqlFor.selectFrom('message_thread_members').selectAll().orderBy('joined_at').orderBy('family_member_id')),
        marked: await all<RawThreads['marked'][number]>(
            reader,
            sqlFor
                .selectFrom('messages')
                .select(['thread_id', 'author_id', 'is_system', (each) => each.fn.max('created_at').as('at')])
                .where((each) => each.or([each('importance', '=', 'urgent'), each('is_system', '=', 1)]))
                .where('deleted_at', 'is', null)
                .groupBy(['thread_id', 'author_id', 'is_system'])
        ),
    };
}

export function toThreads(raw: RawThreads, memberId: string | null): MessageThread[] {
    const membersOf = new Map<string, ThreadMember[]>();
    for (const row of raw.members) {
        const member = toMember(row);
        membersOf.set(member.threadId, [...(membersOf.get(member.threadId) ?? []), member]);
    }
    const urgentIn = new Map<string, string>();
    const doneTo = new Map<string, string>();
    for (const { thread_id, author_id, is_system, at } of raw.marked) {
        const last = flag(is_system) ? doneTo : urgentIn;
        if (thread_id && at && (last === doneTo || author_id !== memberId) && at > (last.get(thread_id) ?? '')) last.set(thread_id, at);
    }
    return raw.threads.map((row) => {
        const members = membersOf.get(row.id) ?? [];
        return {
            id: row.id,
            threadType: oneOf(THREAD_TYPES, row.thread_type, 'group'),
            visibility: row.visibility,
            threadKey: row.thread_key,
            title: row.title,
            isClosed: flag(row.is_closed),
            createdBy: row.created_by,
            latestMessageAt: row.latest_message_at,
            latestMessageAuthorId: row.latest_message_author_id,
            latestMessagePreview: row.latest_message_preview,
            latestIsEvent: row.latest_message_at !== null && doneTo.get(row.id) === row.latest_message_at,
            latestUrgentAt: urgentIn.get(row.id) ?? null,
            createdAt: row.created_at ?? '',
            updatedAt: row.updated_at ?? '',
            members,
            membership: memberId ? members.find((member) => member.familyMemberId === memberId) ?? null : null,
        };
    });
}

const NO_THREADS: MessageThread[] = [];

/** Live. Every thread this device has, newest message first, with the signed-in person's place in each. */
export function useMessageThreads(options?: ReadOptions): QueryResult<MessageThread[]> {
    const device = currentDevice();
    const memberId = device.principal.familyMemberId ?? null;
    return useLiveRead(device.db, ['message_threads', 'message_thread_members', 'messages'], readThreads, (raw) => toThreads(raw, memberId), NO_THREADS, [memberId], options);
}

export type UnreadRow = { thread_id: string | null; unread: number };

/** How many messages from others have come into each of someone's threads since they last had it open. */
export async function readUnread(reader: Reader, memberId: string): Promise<UnreadRow[]> {
    return all<UnreadRow>(
        reader,
        sqlFor
            .selectFrom('messages')
            .innerJoin('message_thread_members', 'message_thread_members.thread_id', 'messages.thread_id')
            .select(['messages.thread_id as thread_id', (count) => count.fn.count<number>('messages.id').as('unread')])
            .where('message_thread_members.family_member_id', '=', memberId)
            .where('messages.author_id', 'is not', memberId)
            .where('messages.deleted_at', 'is', null)
            .where((each) => each.or([each('message_thread_members.last_read_at', 'is', null), each('messages.created_at', '>', each.ref('message_thread_members.last_read_at'))]))
            .groupBy('messages.thread_id')
    );
}

const NONE_UNREAD: ReadonlyMap<string, number> = new Map();

/** Live. How many unread messages each of the signed-in person's threads has. One with none is not in it. */
export function useUnreadCounts(options?: ReadOptions): QueryResult<ReadonlyMap<string, number>> {
    const device = currentDevice();
    const memberId = device.principal.familyMemberId ?? null;
    return useLiveRead(
        device.db,
        ['messages', 'message_thread_members'],
        (reader) => (memberId ? readUnread(reader, memberId) : Promise.resolve([])),
        (rows): ReadonlyMap<string, number> => new Map(rows.flatMap(({ thread_id, unread }) => (thread_id ? [[thread_id, Number(unread)] as const] : []))),
        NONE_UNREAD,
        [memberId],
        options
    );
}

function toFile(row: FileRow): MessageFile {
    const peaks = fromJson(row.waveform_peaks);
    return {
        id: row.id,
        name: row.name ?? '',
        type: row.type ?? '',
        url: row.url ?? '',
        kind: row.kind,
        sizeBytes: row.size_bytes,
        width: row.width,
        height: row.height,
        durationSec: row.duration_sec,
        thumbnailUrl: row.thumbnail_url,
        thumbnailWidth: row.thumbnail_width,
        thumbnailHeight: row.thumbnail_height,
        blurhash: row.blurhash,
        waveformPeaks: Array.isArray(peaks) ? peaks.filter((value): value is number => typeof value === 'number') : null,
    };
}

export interface RawMessages {
    messages: MessageRow[];
    /** Messages answered by those, from before them. */
    answered: MessageRow[];
    files: FileRow[];
    reactions: ReactionRow[];
    acknowledgements: AckRow[];
}

/** A thread's latest `limit` messages, oldest first, with everything on them and the messages they answer. */
export async function readThreadMessages(reader: Reader, threadId: string, limit: number): Promise<RawMessages> {
    const newest = await all<MessageRow>(reader, sqlFor.selectFrom('messages').selectAll().where('thread_id', '=', threadId).orderBy('created_at', 'desc').orderBy('id', 'desc').limit(limit));
    return withEverythingOn(reader, newest.reverse());
}

/** These messages in the order given, with everything on them and the messages they answer. */
export async function readMessages(reader: Reader, ids: readonly string[]): Promise<RawMessages> {
    const found = ids.length ? await all<MessageRow>(reader, sqlFor.selectFrom('messages').selectAll().where('id', 'in', [...ids])) : [];
    const byId = new Map(found.map((row) => [row.id, row]));
    return withEverythingOn(reader, ids.flatMap((id) => byId.get(id) ?? []));
}

async function withEverythingOn(reader: Reader, messages: MessageRow[]): Promise<RawMessages> {
    const inWindow = new Set(messages.map((message) => message.id));
    const earlierIds = Array.from(new Set(messages.map((message) => message.reply_to_id).filter((id): id is string => !!id && !inWindow.has(id))));
    const answered = earlierIds.length ? await all<MessageRow>(reader, sqlFor.selectFrom('messages').selectAll().where('id', 'in', earlierIds)) : [];
    const ids = [...messages, ...answered].map((message) => message.id);
    if (ids.length === 0) return { messages, answered, files: [], reactions: [], acknowledgements: [] };
    return {
        messages,
        answered,
        files: await all<FileRow>(reader, sqlFor.selectFrom('message_attachments').selectAll().where('message_id', 'in', ids).orderBy('created_at').orderBy('id')),
        reactions: await all<ReactionRow>(reader, sqlFor.selectFrom('message_reactions').selectAll().where('message_id', 'in', ids).orderBy('created_at').orderBy('id')),
        acknowledgements: await all<AckRow>(reader, sqlFor.selectFrom('message_acknowledgements').selectAll().where('message_id', 'in', ids).orderBy('created_at').orderBy('id')),
    };
}

export function toMessages(raw: RawMessages): Message[] {
    const byMessage = <Row extends { message_id: string | null }>(rows: readonly Row[]) => {
        const map = new Map<string, Row[]>();
        for (const row of rows) if (row.message_id) map.set(row.message_id, [...(map.get(row.message_id) ?? []), row]);
        return map;
    };
    const files = byMessage(raw.files);
    const reactions = byMessage(raw.reactions);
    const acks = byMessage(raw.acknowledgements);
    const toTarget = (row: MessageRow): MessageReplyTarget => ({
        id: row.id,
        threadId: row.thread_id ?? '',
        authorId: row.author_id,
        body: row.body ?? '',
        importance: oneOf(IMPORTANCE, row.importance, 'normal'),
        isSystem: flag(row.is_system),
        replyToId: row.reply_to_id,
        clientNonce: row.client_nonce,
        createdAt: row.created_at ?? '',
        updatedAt: row.updated_at,
        editedAt: row.edited_at,
        editableUntil: row.editable_until,
        deletedAt: row.deleted_at,
        removedBy: row.removed_by,
        removedReason: row.removed_reason,
        about: toPointer(row),
        attachments: (files.get(row.id) ?? []).map(toFile),
        reactions: (reactions.get(row.id) ?? []).map((reaction) => ({ familyMemberId: reaction.family_member_id ?? '', emoji: reaction.emoji ?? '', createdAt: reaction.created_at ?? '' })),
        acknowledgements: (acks.get(row.id) ?? []).map(
            (ack): MessageAcknowledgement => ({ familyMemberId: ack.family_member_id ?? '', kind: ack.kind === 'acknowledged' ? 'acknowledged' : 'seen', createdAt: ack.created_at ?? '' })
        ),
    });
    const targets = new Map([...raw.messages, ...raw.answered].map((row) => [row.id, toTarget(row)]));
    return raw.messages.map((row) => ({ ...(targets.get(row.id) as MessageReplyTarget), replyTo: row.reply_to_id ? targets.get(row.reply_to_id) ?? null : null }));
}

const NO_MESSAGES: Message[] = [];
export const NOTHING_SAID: RawMessages = { messages: [], answered: [], files: [], reactions: [], acknowledgements: [] };
export const MESSAGE_TABLES = ['messages', 'message_attachments', 'message_reactions', 'message_acknowledgements'] as const;

/** Live. A thread's latest `limit` messages, oldest first. Nothing while no thread is given. */
export function useThreadMessages(threadId: string | null, limit: number, options?: ReadOptions): QueryResult<Message[]> {
    return useLiveRead(
        currentDevice().db,
        MESSAGE_TABLES,
        (reader) => (threadId ? readThreadMessages(reader, threadId, limit) : Promise.resolve(NOTHING_SAID)),
        toMessages,
        NO_MESSAGES,
        [threadId, limit],
        options
    );
}

/** Live. These messages of a conversation, in the order given. */
export function useMessages(ids: readonly string[]): QueryResult<Message[]> {
    return useLiveRead(currentDevice().db, MESSAGE_TABLES, (reader) => (ids.length > 0 ? readMessages(reader, ids) : Promise.resolve(NOTHING_SAID)), toMessages, NO_MESSAGES, [ids.join()]);
}

/** Live. One message, however far back it is, or `null`. */
export function useMessage(messageId: string | null): QueryResult<Message | null> {
    return useLiveRead(currentDevice().db, MESSAGE_TABLES, (reader) => (messageId ? readMessages(reader, [messageId]) : Promise.resolve(NOTHING_SAID)), (raw) => toMessages(raw)[0] ?? null, null, [messageId]);
}
