import 'server-only';

import { randomUUID } from 'crypto';
import { sql, type Transaction } from 'kysely';
import { conversationBetween, isCalledByItsPeople } from '@family-organizer/data/messages/display';
import type { Principal } from '@family-organizer/data/session/principal';
import { checkedPointer, type Pointer } from '@family-organizer/data/things/address';
import type { Database } from '@/db/types';
import { HISTORY_MESSAGE_EDIT_WINDOW_MS } from '@/lib/history-events';
import { MessageServiceError } from '@/lib/message-errors';
import {
    MESSAGE_IMPORTANCE_LEVELS,
    MESSAGE_NOTIFICATION_LEVELS,
    type AcknowledgeMessageRequest,
    type CreateThreadRequest,
    type EditMessageRequest,
    type MarkReadRequest,
    type MessageImportance,
    type MessageNotificationLevel,
    type PointMessageRequest,
    type SendMessageRequest,
    type ThreadPreferencesRequest,
    type ToggleReactionRequest,
    type UploadedMessageAttachment,
} from '@/lib/messaging-types';
import { jsonb, type AppDatabase } from './db';
import { recordHistory } from './history';
import { heartbeat, leave, type ThreadPeer } from './presence';

// Messages (docs/powersync-migration.md, "The server on Postgres").
//
// A device reads threads and messages from its own database and writes none of them: everything said, and every
// change to who is in a thread or how they keep it, is asked of the server and written here. What must be so —
// one thread for two people, a person in a thread once, a reaction once — is a constraint in the database, so a
// request that arrives twice does once what it asks. Each answer is small: the device sees the rest as it syncs.

/** The two threads every family has. A family moved from InstantDB may hold them under other ids, by the same keys. */
export const FAMILY_THREAD_ID = '00000000-0000-4000-8000-000000000001';
export const PARENTS_THREAD_ID = '00000000-0000-4000-8000-000000000002';

type Trx = Transaction<Database>;

export interface MessagingActor {
    id: string;
    name: string;
    isParent: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BODY = 20_000;
const MAX_ATTACHMENTS = 20;

function refuse(status: 400 | 403 | 404 | 409, message: string): never {
    throw new MessageServiceError(status, message);
}

/** An id as it was asked for, or the answer that there is no such thing: a malformed id names nothing. */
function idOr404(value: unknown, missing: string): string {
    if (typeof value !== 'string' || !UUID.test(value)) refuse(404, missing);
    return (value as string).toLowerCase();
}

/** "Eli", "Eli and Fay", "Eli, Fay and Gus". */
const listed = (names: readonly string[]) => [names.slice(0, -1).join(', '), names.at(-1)].filter(Boolean).join(' and ');
const oneLine = (value: unknown) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '');
const optionalNumber = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const optionalInteger = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : null);
const optionalString = (value: unknown) => (typeof value === 'string' && value ? value : null);

/** Who a session speaks as. The shared kid session is nobody in particular, and a message is always somebody's. */
export async function messagingActor(db: AppDatabase, principal: Principal): Promise<MessagingActor> {
    if (!principal.familyMemberId) refuse(403, 'Sign in as yourself to use messages');
    const member = await db.selectFrom('family_members').select(['id', 'name', 'role']).where('id', '=', principal.familyMemberId).executeTakeFirst();
    if (!member) refuse(404, 'Family member not found');
    return { id: member!.id, name: member!.name, isParent: member!.role === 'parent' };
}

// ---- Threads ----

/**
 * Makes sure the family's thread and the parents' thread exist, with everyone who belongs in them. People added
 * afterwards are put in by the database as they are added.
 */
export async function ensureStandingThreads(db: AppDatabase): Promise<{ familyThreadId: string; parentsOnlyThreadId: string }> {
    return db.transaction().execute(async (trx) => {
        const firstParent = await trx.selectFrom('family_members').select('id').where('role', '=', 'parent').orderBy('sort_order').orderBy('id').executeTakeFirst();
        await trx
            .insertInto('message_threads')
            .values([
                { id: FAMILY_THREAD_ID, thread_type: 'family', visibility: 'family', thread_key: 'family', title: 'Family', created_by: firstParent?.id ?? null },
                { id: PARENTS_THREAD_ID, thread_type: 'parents_only', visibility: 'parents_only', thread_key: 'parents_only', title: 'Parents', created_by: firstParent?.id ?? null },
            ])
            .onConflict((conflict) => conflict.column('thread_key').doNothing())
            .execute();
        await sql`
            INSERT INTO message_thread_members (thread_id, family_member_id)
            SELECT thread.id, member.id FROM message_threads AS thread CROSS JOIN family_members AS member
            WHERE thread.thread_key = 'family' OR (thread.thread_key = 'parents_only' AND member.role = 'parent')
            ON CONFLICT DO NOTHING
        `.execute(trx);
        const threads = await trx.selectFrom('message_threads').select(['id', 'thread_key']).where('thread_key', 'in', ['family', 'parents_only']).execute();
        const idOf = (key: string) => threads.find((thread) => thread.thread_key === key)!.id;
        return { familyThreadId: idOf('family'), parentsOnlyThreadId: idOf('parents_only') };
    });
}

/**
 * Opens a conversation: the one there already is for these people, or a new one. Two people have one direct thread
 * between them, however many times it is asked for. A group is a new one each time, unless it is asked for as the
 * conversation `between` its people, which is the one they have.
 */
export async function createThread(db: AppDatabase, actor: MessagingActor, input: CreateThreadRequest): Promise<{ threadId: string; created: boolean }> {
    const type = input?.threadType;
    if (type === 'family') return { threadId: (await ensureStandingThreads(db)).familyThreadId, created: false };
    if (type === 'parents_only') {
        if (!actor.isParent) refuse(403, 'Only parents can create or open parent-only threads');
        return { threadId: (await ensureStandingThreads(db)).parentsOnlyThreadId, created: false };
    }
    if (type !== 'direct' && type !== 'group' && type !== 'between') refuse(400, 'Unknown kind of thread');

    return db.transaction().execute(async (trx) => {
        const family = await trx.selectFrom('family_members').select(['id', 'name']).orderBy('sort_order').orderBy('id').execute();
        const nameOf = new Map(family.map((member) => [member.id, member.name]));
        const asked = Array.isArray(input.participantIds) ? input.participantIds.filter((id): id is string => typeof id === 'string').map((id) => id.toLowerCase()) : [];
        const participants = Array.from(new Set([actor.id, ...asked])).filter((id) => nameOf.has(id));
        const between = type === 'between' ? await conversationOf(trx, actor, participants, nameOf) : null;
        if (between) return { threadId: between, created: false };
        const kind = type === 'direct' || (type === 'between' && participants.length === 2) ? 'direct' : 'group';

        let threadKey: string;
        let title = type === 'between' ? '' : oneLine(input.title);
        if (kind === 'direct') {
            if (participants.length !== 2) refuse(400, 'Direct messages require exactly two participants');
            threadKey = `direct:${participants.slice().sort().join(':')}`;
            title ||= participants.map((id) => nameOf.get(id)).join(' & ');
        } else {
            if (participants.length < 2) refuse(400, 'Group conversations require at least two participants');
            // One that nobody named has an empty title, and each person sees it called by the others in it.
            threadKey = `group:${randomUUID()}`;
        }

        const threadId = randomUUID();
        const made = await trx
            .insertInto('message_threads')
            .values({ id: threadId, thread_type: kind, visibility: 'members', thread_key: threadKey, title: title.slice(0, 200), created_by: actor.id })
            .onConflict((conflict) => conflict.column('thread_key').doNothing())
            .returning('id')
            .executeTakeFirst();
        if (!made) {
            const existing = await trx.selectFrom('message_threads').select('id').where('thread_key', '=', threadKey).executeTakeFirstOrThrow();
            return { threadId: existing.id, created: false };
        }
        await trx
            .insertInto('message_thread_members')
            .values(participants.map((id) => ({ thread_id: threadId, family_member_id: id, member_role: id === actor.id && kind === 'group' ? ('owner' as const) : ('member' as const) })))
            .execute();
        return { threadId, created: true };
    });
}

/** The conversation exactly these people have, if they have one. Asked for by two of them at once, it is found or made once. */
async function conversationOf(trx: Trx, actor: MessagingActor, people: readonly string[], family: ReadonlyMap<string, string>): Promise<string | null> {
    await sql`SELECT pg_advisory_xact_lock(hashtext(${`between:${people.slice().sort().join(':')}`}))`.execute(trx);
    const threads = await trx
        .selectFrom('message_threads')
        .select(['id', 'thread_type', 'title', 'latest_message_at'])
        .where('id', 'in', (mine) => mine.selectFrom('message_thread_members').select('thread_id').where('family_member_id', '=', actor.id))
        .execute();
    if (threads.length === 0) return null;
    const members = await trx.selectFrom('message_thread_members').select(['thread_id', 'family_member_id', 'member_role']).where('thread_id', 'in', threads.map(({ id }) => id)).execute();
    const found = conversationBetween(
        threads.map((thread) => ({
            id: thread.id,
            threadType: thread.thread_type,
            title: thread.title,
            latestMessageAt: thread.latest_message_at,
            members: members.filter(({ thread_id }) => thread_id === thread.id).map((member) => ({ familyMemberId: member.family_member_id, memberRole: member.member_role })),
        })),
        new Set(people),
        family
    );
    return found?.id ?? null;
}

/** The group about to be changed, which anyone in it may do. */
async function groupToChange(trx: Trx, threadId: unknown, actor: MessagingActor) {
    const thread = await threadOr404(trx, threadId, true);
    await mustBeIn(trx, thread.id, actor);
    if (thread.thread_type !== 'group') refuse(400, 'Only a group can be renamed or added to');
    return trx.selectFrom('message_threads').select(['id', 'title']).where('id', '=', thread.id).executeTakeFirstOrThrow();
}

/** Writes in a group what someone did to it. It reads on from their name: "Dana" and then "added Fay". */
async function sayWhatWasDone(trx: Trx, threadId: string, actor: MessagingActor, body: string, now: Date) {
    await trx.insertInto('messages').values({ id: randomUUID(), thread_id: threadId, author_id: actor.id, body, is_system: true, created_at: now, updated_at: now }).execute();
    await trx
        .updateTable('message_threads')
        .set({ latest_message_at: now, latest_message_author_id: actor.id, latest_message_preview: previewOf(body, []), updated_at: now })
        .where('id', '=', threadId)
        .execute();
}

/** Names a group. With nothing for a name, it is called by who is in it again. */
export async function renameGroup(db: AppDatabase, actor: MessagingActor, input: { threadId: string; title?: unknown }, now: Date = new Date()): Promise<{ threadId: string }> {
    const title = oneLine(input?.title).slice(0, 200);
    return db.transaction().execute(async (trx) => {
        const group = await groupToChange(trx, input?.threadId, actor);
        if (title === group.title) return { threadId: group.id };
        await trx.updateTable('message_threads').set({ title }).where('id', '=', group.id).execute();
        await sayWhatWasDone(trx, group.id, actor, title ? `named the group “${title}”` : 'removed the group’s name', now);
        return { threadId: group.id };
    });
}

/**
 * Puts more people in a group. They have all that was said before, and nothing of it waits for them as unread. Nobody
 * is taken out of one: David would rather start another.
 */
export async function addToGroup(db: AppDatabase, actor: MessagingActor, input: { threadId: string; participantIds?: unknown }, now: Date = new Date()): Promise<{ threadId: string; added: string[] }> {
    const asked = new Set((Array.isArray(input?.participantIds) ? input.participantIds : []).filter((id): id is string => typeof id === 'string').map((id) => id.toLowerCase()));
    return db.transaction().execute(async (trx) => {
        const group = await groupToChange(trx, input?.threadId, actor);
        const members = await trx.selectFrom('message_thread_members').select(['family_member_id', 'member_role']).where('thread_id', '=', group.id).execute();
        const isIn = new Set(members.filter(({ member_role }) => member_role !== 'watcher').map(({ family_member_id }) => family_member_id));
        const family = await trx.selectFrom('family_members').select(['id', 'name']).orderBy('sort_order').orderBy('id').execute();
        const added = family.filter(({ id }) => asked.has(id) && !isIn.has(id));
        if (added.length === 0) return { threadId: group.id, added: [] };
        await trx
            .insertInto('message_thread_members')
            .values(added.map(({ id }) => ({ thread_id: group.id, family_member_id: id, member_role: 'member' as const, joined_at: now, last_read_at: new Date(now.getTime() - 1) })))
            .onConflict((conflict) => conflict.columns(['thread_id', 'family_member_id']).doUpdateSet({ member_role: 'member', notification_level: 'all', is_archived: false }))
            .execute();
        // Groups made before had their people's names for a title, which would now leave someone out.
        const names = family.filter(({ id }) => isIn.has(id)).map(({ name }) => name);
        if (isCalledByItsPeople(group.title, names)) await trx.updateTable('message_threads').set({ title: '' }).where('id', '=', group.id).execute();
        await sayWhatWasDone(trx, group.id, actor, `added ${listed(added.map(({ name }) => name))}`, now);
        return { threadId: group.id, added: added.map(({ id }) => id) };
    });
}

async function threadOr404(trx: Trx, threadId: unknown, lock = false) {
    const id = idOr404(threadId, 'Thread not found');
    const query = trx.selectFrom('message_threads').select(['id', 'thread_key', 'thread_type']).where('id', '=', id);
    const thread = await (lock ? query.forUpdate() : query).executeTakeFirst();
    if (!thread) refuse(404, 'Thread not found');
    return thread!;
}

async function membershipOf(trx: Trx, threadId: string, memberId: string) {
    return trx.selectFrom('message_thread_members').select(['member_role', 'is_archived', 'pinned_at']).where('thread_id', '=', threadId).where('family_member_id', '=', memberId).executeTakeFirst();
}

async function mustBeIn(trx: Trx, threadId: string, actor: MessagingActor) {
    const membership = await membershipOf(trx, threadId, actor.id);
    if (!membership) refuse(403, 'You are not a member of this thread');
    return membership!;
}

// ---- Messages ----

function checkedAttachments(value: unknown): UploadedMessageAttachment[] {
    if (value == null) return [];
    if (!Array.isArray(value) || value.length > MAX_ATTACHMENTS) refuse(400, 'Attachments are not a list of files');
    return (value as UploadedMessageAttachment[]).map((attachment) => {
        if (!attachment || typeof attachment.id !== 'string' || !UUID.test(attachment.id) || !oneLine(attachment.name) || !optionalString(attachment.url) || !optionalString(attachment.type)) {
            refuse(400, 'An attachment is missing its id, name, type or place');
        }
        return attachment;
    });
}

/** What a message is about, as its columns hold it. Whether the thing is there is not asked: a message may outlive it. */
function pointerColumns(value: Pointer | null | undefined) {
    if (value == null) return { about: null, about_name: null, about_within: [] };
    const pointer = checkedPointer(value) ?? refuse(400, 'What the message is about could not be read');
    return { about: pointer.address, about_name: pointer.name, about_within: [...pointer.within] };
}

function previewOf(body: string, attachments: ReadonlyArray<{ name: string }>): string {
    const said = oneLine(body);
    if (said) return said.slice(0, 160);
    if (attachments.length === 1) return `Attachment: ${attachments[0].name}`;
    if (attachments.length > 1) return `${attachments.length} attachments`;
    return 'New message';
}

export interface SentMessage {
    messageId: string;
    threadId: string;
    createdAt: string;
    /** True when this message had been sent before, and this is the answer to its being sent again. */
    alreadySent: boolean;
}

/**
 * Says something in a thread. A message that carries its device's own word for it is sent once however many
 * times the request arrives. The time on it is the server's, which is what orders a thread the same for everyone.
 */
export async function sendMessage(db: AppDatabase, actor: MessagingActor, input: SendMessageRequest, now: Date = new Date()): Promise<SentMessage> {
    const body = typeof input?.body === 'string' ? input.body.trim() : '';
    const attachments = checkedAttachments(input?.attachments);
    if (!body && attachments.length === 0) refuse(400, 'Message body or attachment is required');
    if (body.length > MAX_BODY) refuse(400, 'That message is too long');
    const importance = (input.importance ?? 'normal') as MessageImportance;
    if (!MESSAGE_IMPORTANCE_LEVELS.includes(importance)) refuse(400, 'Unknown importance');
    if (!actor.isParent && (importance === 'announcement' || importance === 'needs_ack')) refuse(403, 'Only parents can send announcements or acknowledgement requests');
    const nonce = optionalString(input.clientNonce)?.slice(0, 200) ?? null;
    const about = pointerColumns(input.about);

    return db.transaction().execute(async (trx) => {
        // Holding the thread orders what is said in it, so the newest message it names is the newest.
        const thread = await threadOr404(trx, input.threadId, true);
        await mustBeIn(trx, thread.id, actor);

        let replyTo: string | null = null;
        if (input.replyToMessageId) {
            replyTo = idOr404(input.replyToMessageId, 'The message being answered was not found');
            const answered = await trx.selectFrom('messages').select('id').where('id', '=', replyTo).where('thread_id', '=', thread.id).executeTakeFirst();
            if (!answered) refuse(404, 'The message being answered was not found');
        }

        const messageId = randomUUID();
        const sent = await trx
            .insertInto('messages')
            .values({
                id: messageId,
                thread_id: thread.id,
                author_id: actor.id,
                body,
                importance,
                reply_to_id: replyTo,
                client_nonce: nonce,
                ...about,
                created_at: now,
                updated_at: now,
                editable_until: new Date(now.getTime() + HISTORY_MESSAGE_EDIT_WINDOW_MS),
            })
            .onConflict((conflict) => conflict.columns(['thread_id', 'author_id', 'client_nonce']).where('client_nonce', 'is not', null).doNothing())
            .returning('id')
            .executeTakeFirst();
        if (!sent) {
            const earlier = await trx.selectFrom('messages').select(['id', 'created_at']).where('thread_id', '=', thread.id).where('author_id', '=', actor.id).where('client_nonce', '=', nonce).executeTakeFirstOrThrow();
            return { messageId: earlier.id, threadId: thread.id, createdAt: earlier.created_at, alreadySent: true };
        }

        if (attachments.length > 0) {
            const taken = await trx.selectFrom('message_attachments').select('id').where('id', 'in', attachments.map((attachment) => attachment.id.toLowerCase())).executeTakeFirst();
            if (taken) refuse(409, 'One of those files has already been sent');
            await trx
                .insertInto('message_attachments')
                .values(
                    attachments.map((attachment) => ({
                        id: attachment.id.toLowerCase(),
                        message_id: messageId,
                        name: oneLine(attachment.name),
                        type: attachment.type,
                        url: attachment.url,
                        kind: optionalString(attachment.kind),
                        size_bytes: optionalInteger(attachment.sizeBytes),
                        width: optionalInteger(attachment.width),
                        height: optionalInteger(attachment.height),
                        duration_sec: optionalNumber(attachment.durationSec),
                        thumbnail_url: optionalString(attachment.thumbnailUrl),
                        thumbnail_width: optionalInteger(attachment.thumbnailWidth),
                        thumbnail_height: optionalInteger(attachment.thumbnailHeight),
                        blurhash: optionalString(attachment.blurhash),
                        waveform_peaks: Array.isArray(attachment.waveformPeaks) ? jsonb(attachment.waveformPeaks) : null,
                        created_at: now,
                        updated_at: now,
                    }))
                )
                .execute();
        }
        await trx
            .updateTable('message_threads')
            .set({ latest_message_at: now, latest_message_author_id: actor.id, latest_message_preview: previewOf(body, attachments), updated_at: now })
            .where('id', '=', thread.id)
            .execute();

        if (actor.isParent && importance === 'announcement' && thread.thread_key === 'family') {
            await recordHistory(trx, {
                occurredAt: now,
                domain: 'messages',
                actionType: 'message_announcement',
                summary: `${actor.name} posted an announcement in Family`,
                source: 'manual',
                actorId: actor.id,
                messageThreadId: thread.id,
                messageId,
                metadata: { importance, threadType: thread.thread_type },
            });
        }
        return { messageId, threadId: thread.id, createdAt: now.toISOString(), alreadySent: false };
    });
}

async function messageOr404(trx: Trx, messageId: unknown) {
    const id = idOr404(messageId, 'Message not found');
    const message = await trx.selectFrom('messages').select(['id', 'thread_id', 'author_id', 'is_system', 'editable_until', 'deleted_at']).where('id', '=', id).forUpdate().executeTakeFirst();
    if (!message) refuse(404, 'Message not found');
    return message!;
}

/**
 * A message that is about to be changed, with its thread held first, as someone sending to the thread holds it. In
 * the other order, a change and an answer to the same message could each wait for the other.
 */
async function messageToChange(trx: Trx, messageId: unknown) {
    const id = idOr404(messageId, 'Message not found');
    const found = await trx.selectFrom('messages').select('thread_id').where('id', '=', id).executeTakeFirst();
    if (!found) refuse(404, 'Message not found');
    await threadOr404(trx, found!.thread_id, true);
    return messageOr404(trx, id);
}

/** Makes a thread show the newest message still standing in it, or none. The thread is already held. */
async function showLatest(trx: Trx, threadId: string) {
    const latest = await trx
        .selectFrom('messages')
        .select(['id', 'author_id', 'body', 'created_at'])
        .where('thread_id', '=', threadId)
        .where('deleted_at', 'is', null)
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(1)
        .executeTakeFirst();
    const files = latest ? await trx.selectFrom('message_attachments').select('name').where('message_id', '=', latest.id).execute() : [];
    await trx
        .updateTable('message_threads')
        .set({
            latest_message_at: latest?.created_at ?? null,
            latest_message_author_id: latest?.author_id ?? null,
            latest_message_preview: latest ? previewOf(latest.body, files) : null,
        })
        .where('id', '=', threadId)
        .execute();
}

const stillEditable = (message: { editable_until: string | null }, now: Date) => message.editable_until !== null && now.getTime() <= new Date(message.editable_until).getTime();

/** Rewords a message, which its author may do for a few minutes after sending it. */
export async function editMessage(db: AppDatabase, actor: MessagingActor, input: EditMessageRequest, now: Date = new Date()): Promise<{ messageId: string }> {
    return db.transaction().execute(async (trx) => {
        const message = await messageToChange(trx, input?.messageId);
        if (message.author_id !== actor.id) refuse(403, 'Only the author can edit this message');
        if (message.deleted_at !== null || !stillEditable(message, now)) refuse(409, 'This message can no longer be edited');
        const body = typeof input.body === 'string' ? input.body.trim() : '';
        if (!body) refuse(400, 'Message body is required');
        if (body.length > MAX_BODY) refuse(400, 'That message is too long');
        await trx.updateTable('messages').set({ body, edited_at: now, updated_at: now }).where('id', '=', message.id).execute();
        await showLatest(trx, message.thread_id);
        return { messageId: message.id };
    });
}

/**
 * Says what a message is about, or that it is about nothing. Its author may at any time, and so may a parent in the
 * conversation. It files the message and leaves its words as they were, so it does not count as rewording it.
 */
export async function pointMessage(db: AppDatabase, actor: MessagingActor, input: PointMessageRequest, now: Date = new Date()): Promise<{ messageId: string }> {
    const about = pointerColumns(input?.about);
    return db.transaction().execute(async (trx) => {
        const message = await messageOr404(trx, input?.messageId);
        await mustBeIn(trx, message.thread_id, actor);
        if (message.author_id !== actor.id && !actor.isParent) refuse(403, 'Only whoever wrote a message or a parent can say what it is about');
        if (message.deleted_at !== null || message.is_system) refuse(409, 'A deleted message cannot be about something');
        await trx.updateTable('messages').set({ ...about, updated_at: now }).where('id', '=', message.id).execute();
        return { messageId: message.id };
    });
}

/**
 * Takes a message back: its author for a few minutes, a parent at any time. Its place in the thread stays, and
 * nothing of what it said, carried or was about does.
 */
export async function removeMessage(db: AppDatabase, actor: MessagingActor, input: { messageId: string; reason?: string | null }, now: Date = new Date()): Promise<{ messageId: string }> {
    return db.transaction().execute(async (trx) => {
        const message = await messageToChange(trx, input?.messageId);
        if (message.author_id !== actor.id && !actor.isParent) refuse(403, 'You cannot remove this message');
        if (!actor.isParent && !stillEditable(message, now)) refuse(409, 'This message can no longer be removed');
        if (message.deleted_at !== null) return { messageId: message.id };
        const reason = oneLine(input.reason).slice(0, 200) || (actor.isParent ? 'Removed by parent' : 'Deleted by author');
        await trx.updateTable('messages').set({ body: '', ...pointerColumns(null), deleted_at: now, removed_by: actor.id, removed_reason: reason, updated_at: now }).where('id', '=', message.id).execute();
        await trx.deleteFrom('message_attachments').where('message_id', '=', message.id).execute();
        await showLatest(trx, message.thread_id);
        return { messageId: message.id };
    });
}

/** Gives a message an emoji, or takes back the one already given. */
export async function toggleReaction(db: AppDatabase, actor: MessagingActor, input: ToggleReactionRequest, now: Date = new Date()): Promise<{ active: boolean }> {
    return db.transaction().execute(async (trx) => {
        const message = await messageOr404(trx, input?.messageId);
        await mustBeIn(trx, message.thread_id, actor);
        const emoji = oneLine(input.emoji);
        if (!emoji || emoji.length > 32) refuse(400, 'Emoji is required');
        const mine = { message_id: message.id, family_member_id: actor.id, emoji };
        const taken = await trx.deleteFrom('message_reactions').where('message_id', '=', mine.message_id).where('family_member_id', '=', mine.family_member_id).where('emoji', '=', emoji).returning('emoji').executeTakeFirst();
        if (taken) return { active: false };
        await trx.insertInto('message_reactions').values({ ...mine, created_at: now }).execute();
        return { active: true };
    });
}

/** Records that someone has seen a message, or acknowledged one that asked to be. Once is enough. */
export async function acknowledgeMessage(db: AppDatabase, actor: MessagingActor, input: AcknowledgeMessageRequest, now: Date = new Date()): Promise<{ kind: 'seen' | 'acknowledged' }> {
    const kind = input?.kind;
    if (kind !== 'seen' && kind !== 'acknowledged') refuse(400, 'An acknowledgement says seen or acknowledged');
    return db.transaction().execute(async (trx) => {
        const message = await messageOr404(trx, input.messageId);
        await mustBeIn(trx, message.thread_id, actor);
        await trx
            .insertInto('message_acknowledgements')
            .values({ message_id: message.id, family_member_id: actor.id, kind, created_at: now })
            .onConflict((conflict) => conflict.columns(['message_id', 'family_member_id', 'kind']).doNothing())
            .execute();
        return { kind };
    });
}

// ---- How someone keeps a thread ----

/** Records how far someone has read, which also brings a thread they had put away back. */
export async function markThreadRead(db: AppDatabase, actor: MessagingActor, input: MarkReadRequest, now: Date = new Date()): Promise<{ threadId: string; lastReadAt: string; lastReadMessageId: string | null }> {
    return db.transaction().execute(async (trx) => {
        const thread = await threadOr404(trx, input?.threadId);
        await mustBeIn(trx, thread.id, actor);
        let lastRead: string | null = null;
        if (input.lastReadMessageId) {
            lastRead = idOr404(input.lastReadMessageId, 'That message is not in this thread');
            // A place in a thread is at one of its own messages.
            const inThread = await trx.selectFrom('messages').select('id').where('id', '=', lastRead).where('thread_id', '=', thread.id).executeTakeFirst();
            if (!inThread) refuse(404, 'That message is not in this thread');
        }
        await trx
            .updateTable('message_thread_members')
            .set({ is_archived: false, last_read_at: now, ...(lastRead ? { last_read_message_id: lastRead } : {}) })
            .where('thread_id', '=', thread.id)
            .where('family_member_id', '=', actor.id)
            .execute();
        return { threadId: thread.id, lastReadAt: now.toISOString(), lastReadMessageId: lastRead };
    });
}

/** Pins a thread, puts it away, or changes what it may interrupt someone for. Only what is given changes. */
export async function updateThreadPreferences(db: AppDatabase, actor: MessagingActor, input: ThreadPreferencesRequest, now: Date = new Date()): Promise<{ threadId: string }> {
    if (input?.notificationLevel != null && !MESSAGE_NOTIFICATION_LEVELS.includes(input.notificationLevel)) refuse(400, 'Unknown notification level');
    return db.transaction().execute(async (trx) => {
        const thread = await threadOr404(trx, input?.threadId);
        const membership = await mustBeIn(trx, thread.id, actor);
        const changes: { is_archived?: boolean; pinned_at?: Date | string | null; notification_level?: MessageNotificationLevel } = {};
        if (typeof input.isArchived === 'boolean') changes.is_archived = input.isArchived;
        // Pinned again, a thread keeps the time it was first pinned at, which is its place among the pinned.
        if (typeof input.isPinned === 'boolean') changes.pinned_at = input.isPinned ? (membership.pinned_at ?? now) : null;
        if (input.notificationLevel) changes.notification_level = input.notificationLevel;
        if (Object.keys(changes).length > 0) {
            await trx.updateTable('message_thread_members').set(changes).where('thread_id', '=', thread.id).where('family_member_id', '=', actor.id).execute();
        }
        return { threadId: thread.id };
    });
}

/** A parent looks in on a thread they are not part of. */
export async function watchThread(db: AppDatabase, actor: MessagingActor, input: { threadId: string }, now: Date = new Date()): Promise<{ threadId: string }> {
    if (!actor.isParent) refuse(403, 'Only parents can watch other threads');
    return db.transaction().execute(async (trx) => {
        const thread = await threadOr404(trx, input?.threadId);
        await trx
            .insertInto('message_thread_members')
            .values({ thread_id: thread.id, family_member_id: actor.id, member_role: 'watcher', notification_level: 'watch', joined_at: now })
            .onConflict((conflict) => conflict.columns(['thread_id', 'family_member_id']).doNothing())
            .execute();
        return { threadId: thread.id };
    });
}

/**
 * Says someone has a thread open, writing or not, and answers with everyone else who has. Someone in the thread
 * may, and a parent, who can look into any thread.
 */
export async function threadPresence(db: AppDatabase, actor: MessagingActor, input: { threadId?: unknown; composing?: unknown; avatarUrl?: unknown }): Promise<{ peers: ThreadPeer[] }> {
    return db.transaction().execute(async (trx) => {
        const thread = await threadOr404(trx, input?.threadId);
        if (!actor.isParent && !(await membershipOf(trx, thread.id, actor.id))) refuse(404, 'Thread not found');
        const avatarUrl = typeof input?.avatarUrl === 'string' ? input.avatarUrl.slice(0, 500) : '';
        return { peers: heartbeat(thread.id, { familyMemberId: actor.id, name: actor.name, avatarUrl, composing: input?.composing === true }) };
    });
}

/** Someone has closed a thread. */
export async function leaveThreadPresence(_db: AppDatabase, actor: MessagingActor, input: { threadId?: unknown }): Promise<{ threadId: string }> {
    const threadId = idOr404(input?.threadId, 'Thread not found');
    leave(threadId, actor.id);
    return { threadId };
}

/** A parent who was only looking in leaves; someone who belongs to the thread puts it away instead. */
export async function stopWatchingThread(db: AppDatabase, actor: MessagingActor, input: { threadId: string }): Promise<{ threadId: string }> {
    return db.transaction().execute(async (trx) => {
        const thread = await threadOr404(trx, input?.threadId);
        const membership = await membershipOf(trx, thread.id, actor.id);
        const mine = { thread: thread.id, member: actor.id };
        if (membership?.member_role === 'watcher') {
            await trx.deleteFrom('message_thread_members').where('thread_id', '=', mine.thread).where('family_member_id', '=', mine.member).execute();
        } else if (membership) {
            await trx.updateTable('message_thread_members').set({ is_archived: true }).where('thread_id', '=', mine.thread).where('family_member_id', '=', mine.member).execute();
        }
        return { threadId: thread.id };
    });
}

// ---- Where to send a notification ----

/** Records a phone that may be notified for someone. A phone belongs to whoever last signed in on it. */
export async function registerPushDevice(db: AppDatabase, actor: MessagingActor, input: { token?: unknown; platform?: unknown; isEnabled?: unknown }, now: Date = new Date()): Promise<{ token: string; platform: string; isEnabled: boolean }> {
    const token = typeof input?.token === 'string' ? input.token.trim() : '';
    const platform = typeof input?.platform === 'string' ? input.platform.trim() : '';
    if (!token || token.length > 4096 || !platform || platform.length > 40) refuse(400, 'A push device needs a token and a platform');
    const isEnabled = input.isEnabled !== false;
    await db
        .insertInto('push_devices')
        .values({ id: randomUUID(), family_member_id: actor.id, token, platform, is_enabled: isEnabled, last_seen_at: now })
        .onConflict((conflict) => conflict.column('token').doUpdateSet({ family_member_id: actor.id, platform, is_enabled: isEnabled, last_seen_at: now }))
        .execute();
    return { token, platform, isEnabled };
}
