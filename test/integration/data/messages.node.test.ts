import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    acknowledgeMessage,
    editMessage,
    ensureStandingThreads,
    markThreadRead,
    openThread,
    sendMessage,
    toggleReaction,
    updateThreadPreferences,
    type Principal,
} from '@family-organizer/data';
import { readThreadMessages, readThreads, readUnread, toMessages, toThreads } from '@family-organizer/data/messages/reads';
import { OfflineError, ServerRefusedError } from '@family-organizer/data/powersync/server';
import type { TestDevice } from '@/test/utils/device';
import { household, type Household } from '@/test/utils/data-area';
import { DANA, ELI, FAY, seedFamily } from '@/test/utils/family-fixture';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';

// Messages on a device: every change is asked of the real message routes, and what the server then holds is read
// back from the device's own database, threads with who is in them, messages with what is on them.

const parent: Principal = { type: 'parent', familyMemberId: DANA };
const eli: Principal = { type: 'kid', familyMemberId: ELI };
const fay: Principal = { type: 'kid', familyMemberId: FAY };

let server: TestDatabase;
let home: Household;
beforeEach(async () => {
    server = await createTestDatabase();
    await seedFamily(server);
    home = household(() => server);
});
afterEach(async () => {
    await home.close();
    await server.close();
});

const onServer = async <Row = Record<string, any>>(text: string, params: unknown[] = []) => (await server.sql.query<Row>(text, params as any[])).rows;
const threadsOn = async (device: TestDevice, memberId: string) => toThreads(await readThreads(device.device.db), memberId);
const messagesOn = async (device: TestDevice, threadId: string, limit = 50) => toMessages(await readThreadMessages(device.device.db, threadId, limit));
/** Gives messages the times they were sent a minute apart, so their order does not hang on the clock's resolution. */
const spaceOut = async (ids: readonly string[]) => {
    for (let index = 0; index < ids.length; index++) await server.sql.query(`UPDATE messages SET created_at = $2 WHERE id = $1`, [ids[index], `2026-03-09T12:0${index}:00Z`]);
};

describe('threads on a device', () => {
    it('say how many messages from others have come since they were last open', async () => {
        const device = await home.deviceFor(eli, { online: true });
        const threadId = await openThread({ threadType: 'group', participantIds: [DANA, FAY], title: 'Den' });
        const mine = (await sendMessage({ threadId, body: 'mine' })).messageId;
        await home.sync(device);
        expect(await readUnread(device.device.db, ELI)).toEqual([]);

        const other = await home.deviceFor(fay, { online: true });
        const first = (await sendMessage({ threadId, body: 'one' })).messageId;
        await sendMessage({ threadId, body: 'two' });
        await home.sync(other);
        // What she wrote is no news to her, and she has not had the thread open for what he did.
        expect(await readUnread(other.device.db, FAY)).toEqual([{ thread_id: threadId, unread: 1 }]);
        await markThreadRead(threadId, first);
        await home.sync(other);
        expect(await readUnread(other.device.db, FAY)).toEqual([]);

        await home.sync(device);
        expect(await readUnread(device.device.db, ELI)).toEqual([{ thread_id: threadId, unread: 2 }]);
        expect(mine).toBeTruthy();
    });

    it('arrive with who is in each, and the signed-in person\'s own place in it', async () => {
        const device = await home.deviceFor(eli, { online: true });
        const { familyThreadId, parentsOnlyThreadId } = await ensureStandingThreads();
        const direct = await openThread({ threadType: 'direct', participantIds: [FAY] });
        expect(await openThread({ threadType: 'direct', participantIds: [FAY] })).toBe(direct);
        await sendMessage({ threadId: direct, body: 'first' });
        await home.sync(device);

        const threads = await threadsOn(device, ELI);
        expect(threads[0]).toMatchObject({ id: direct, threadType: 'direct', latestMessageAuthorId: ELI, membership: { familyMemberId: ELI, memberRole: 'member' } });
        expect(threads[0]?.members.map((member) => member.familyMemberId).sort()).toEqual([ELI, FAY].sort());
        const parents = threads.find((thread) => thread.id === parentsOnlyThreadId);
        expect(parents).toMatchObject({ threadType: 'parents_only', membership: null });
        expect(threads.find((thread) => thread.id === familyThreadId)?.members).toHaveLength(3);
    });

    it('are pinned, quieted and read up to a message by asking, and show it once delivered', async () => {
        const device = await home.deviceFor(eli, { online: true });
        const { familyThreadId } = await ensureStandingThreads();
        const { messageId } = await sendMessage({ threadId: familyThreadId, body: 'hello' });
        await updateThreadPreferences(familyThreadId, { isPinned: true, notificationLevel: 'mute' });
        await markThreadRead(familyThreadId, messageId);
        await home.sync(device);

        const membership = (await threadsOn(device, ELI)).find((thread) => thread.id === familyThreadId)?.membership;
        expect(membership).toMatchObject({ notificationLevel: 'mute', lastReadMessageId: messageId, isArchived: false });
        expect(membership?.pinnedAt).toBeTruthy();
    });
});

describe('a thread\'s messages on a device', () => {
    it('come oldest first, the latest few, with reactions, acknowledgements and the message each answers, however far back', async () => {
        const device = await home.deviceFor(eli, { online: true });
        const { familyThreadId } = await ensureStandingThreads();
        const first = (await sendMessage({ threadId: familyThreadId, body: 'one' })).messageId;
        const second = (await sendMessage({ threadId: familyThreadId, body: 'two' })).messageId;
        const third = (await sendMessage({ threadId: familyThreadId, body: 'three', replyToMessageId: first })).messageId;
        await spaceOut([first, second, third]);
        expect(await toggleReaction(second, '👍')).toEqual({ active: true });
        await acknowledgeMessage(third, 'acknowledged');
        await editMessage(second, 'two, reworded');
        await home.sync(device);

        const messages = await messagesOn(device, familyThreadId, 2);
        expect(messages.map((message) => message.id)).toEqual([second, third]);
        expect(messages[0]).toMatchObject({ authorId: ELI, body: 'two, reworded', reactions: [{ familyMemberId: ELI, emoji: '👍' }], replyTo: null });
        expect(messages[0]?.editedAt).toBeTruthy();
        expect(messages[1]).toMatchObject({ acknowledgements: [{ familyMemberId: ELI, kind: 'acknowledged' }], replyToId: first, replyTo: { id: first, body: 'one' } });
        expect((await messagesOn(device, familyThreadId)).map((message) => message.id)).toEqual([first, second, third]);
    });

    it('are sent once however often the same message is asked for, and are the server\'s to refuse', async () => {
        const device = await home.deviceFor(fay, { online: true });
        const { familyThreadId, parentsOnlyThreadId } = await ensureStandingThreads();
        const once = await sendMessage({ threadId: familyThreadId, body: 'again?', clientNonce: 'nonce-1' });
        const twice = await sendMessage({ threadId: familyThreadId, body: 'again?', clientNonce: 'nonce-1' });
        expect([twice.messageId, twice.alreadySent]).toEqual([once.messageId, true]);
        await expect(sendMessage({ threadId: parentsOnlyThreadId, body: 'let me in' })).rejects.toBeInstanceOf(ServerRefusedError);
        await home.sync(device);
        expect((await messagesOn(device, familyThreadId)).map((message) => message.id)).toEqual([once.messageId]);
        expect(await onServer(`SELECT count(*)::int AS n FROM messages`)).toEqual([{ n: 1 }]);
    });

    it('cannot be sent without a connection', async () => {
        await home.deviceFor(parent);
        await expect(sendMessage({ threadId: 'any', body: 'hello' })).rejects.toBeInstanceOf(OfflineError);
    });
});
