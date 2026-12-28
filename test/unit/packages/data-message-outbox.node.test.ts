import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Address, Message } from '@family-organizer/data';
import { MessageOutbox, type OutboxPlatform, type UnsentMessage } from '../../../packages/data/src/messages/outbox';
import { OfflineError, ServerRefusedError } from '../../../packages/data/src/powersync/server';

const { sendMessage } = vi.hoisted(() => ({ sendMessage: vi.fn() }));
vi.mock('../../../packages/data/src/messages/actions', () => ({ sendMessage }));
vi.mock('../../../packages/data/src/powersync/current', () => ({ newId: () => crypto.randomUUID() }));

// Messages waiting for a connection, against a server that is there or not.

const ELI = 'eli';
const HERE = 'thread-1';
const ELSEWHERE = 'thread-2';

let kept: Map<string, UnsentMessage<string>>;
let isOnline: boolean;
let comeBack: () => void;
const upload = vi.fn(async (files: readonly string[]) => files.map((name) => ({ id: name, name, url: `up/${name}`, type: 'image/png' })));
const platform: OutboxPlatform<string> = {
    upload: (files) => {
        if (!isOnline) throw new TypeError('Failed to fetch');
        return upload(files);
    },
    show: (name) => ({ id: name, name, type: 'image/png', url: `here/${name}` }),
    keep: {
        load: async (memberId) => Array.from(kept).filter(([key]) => key.startsWith(`${memberId}/`)).map(([, message]) => message),
        put: async (memberId, message) => void kept.set(`${memberId}/${message.id}`, message),
        drop: async (memberId, id) => void kept.delete(`${memberId}/${id}`),
    },
    isOffline: () => !isOnline,
    onReturn: (tryNow) => {
        comeBack = tryNow;
        return () => {
            comeBack = () => undefined;
        };
    },
};
const refused = vi.fn();

let close: (() => void) | null;
async function open(memberId = ELI) {
    const outbox = new MessageOutbox(memberId, platform, refused);
    const end = outbox.start();
    close = end;
    await vi.advanceTimersByTimeAsync(0);
    return outbox;
}
const saying = (body: string, threadId = HERE, files: string[] = []) => ({ threadId, body, files, importance: 'normal' as const, replyTo: null, about: null });
const settle = () => vi.advanceTimersByTimeAsync(0);
const shown = (outbox: MessageOutbox<string>, held: Message[] = [], threadId = HERE) => outbox.waitingIn(threadId, held).map(({ body, sending }) => [body, sending]);
const arrived = () => sendMessage.mock.calls.map(([{ body }]) => body);

beforeEach(() => {
    vi.useFakeTimers();
    kept = new Map();
    isOnline = true;
    refused.mockClear();
    upload.mockClear();
    sendMessage.mockReset().mockImplementation(async () => {
        if (!isOnline) throw new OfflineError();
        return { messageId: 'made', threadId: HERE, createdAt: '', alreadySent: false };
    });
});
afterEach(() => {
    close?.();
    vi.useRealTimers();
});

describe('a message with no connection', () => {
    it('says that it waits, and goes by itself, in the order it was written, once there is one', async () => {
        const outbox = await open();
        isOnline = false;
        outbox.send(saying('First'));
        outbox.send(saying('Second'));
        expect(shown(outbox)).toEqual([['First', 'waiting'], ['Second', 'waiting']]);
        await settle();
        expect(shown(outbox)).toEqual([['First', 'later'], ['Second', 'later']]);
        expect(refused).not.toHaveBeenCalled();

        sendMessage.mockClear();
        isOnline = true;
        comeBack();
        await settle();
        expect(arrived()).toEqual(['First', 'Second']);
        expect(kept.size).toBe(0);
    });

    it('is tried again now and then where nothing says that the connection is back', async () => {
        const outbox = await open();
        isOnline = false;
        outbox.send(saying('Hello'));
        await vi.advanceTimersByTimeAsync(10 * 60_000);
        const tries = sendMessage.mock.calls.length;
        // Often at first, and then once a minute.
        expect(tries).toBeGreaterThan(8);
        expect(tries).toBeLessThan(20);
        isOnline = true;
        await vi.advanceTimersByTimeAsync(60_000);
        expect(shown(outbox)).toEqual([['Hello', 'waiting']]);
        expect(kept.size).toBe(0);
    });

    it('is sent once the app is open again, as the same message and with its files', async () => {
        const first = await open();
        isOnline = false;
        first.send(saying('Look', HERE, ['rope.png']));
        await settle();
        const [{ clientNonce }] = first.waitingIn(HERE, []);
        close!();

        isOnline = true;
        await vi.advanceTimersByTimeAsync(10 * 60_000);
        expect(sendMessage).not.toHaveBeenCalled();
        await open();
        expect(sendMessage).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ body: 'Look', clientNonce, attachments: [expect.objectContaining({ url: 'up/rope.png' })] }));
    });

    it('waits for its writer, and is not sent as whoever is on the device next', async () => {
        const outbox = await open();
        isOnline = false;
        outbox.send(saying('Only mine'));
        await settle();
        close!();
        isOnline = true;
        sendMessage.mockClear();
        const dana = await open('dana');
        expect(shown(dana)).toEqual([]);
        expect(sendMessage).not.toHaveBeenCalled();
        close!();
        await open();
        expect(arrived()).toEqual(['Only mine']);
    });

    it('can be deleted, and then does not go', async () => {
        const outbox = await open();
        isOnline = false;
        outbox.send(saying('Never mind'));
        await settle();
        outbox.discard(outbox.waitingIn(HERE, [])[0]!.id);
        expect(shown(outbox)).toEqual([]);
        sendMessage.mockClear();
        isOnline = true;
        comeBack();
        await vi.advanceTimersByTimeAsync(60_000);
        expect(sendMessage).not.toHaveBeenCalled();
        expect(kept.size).toBe(0);
    });

    it('is not kept after all when it is deleted while its files are still being', async () => {
        const slowly = vi.spyOn(platform.keep, 'put').mockImplementation(async (memberId, message) => {
            await new Promise((resolve) => setTimeout(resolve, 50));
            kept.set(`${memberId}/${message.id}`, message);
        });
        const outbox = await open();
        isOnline = false;
        outbox.send(saying('Never mind', HERE, ['rope.png']));
        outbox.discard(outbox.waitingIn(HERE, [])[0]!.id);
        await vi.advanceTimersByTimeAsync(100);
        expect(slowly).toHaveBeenCalledOnce();
        expect(kept.size).toBe(0);
        slowly.mockRestore();
    });

    it.each([502, 503, 429, 401])('waits too while the server answers %i', async (status) => {
        const outbox = await open();
        sendMessage.mockRejectedValueOnce(new ServerRefusedError('Not now.', status, null));
        outbox.send(saying('Hello'));
        await settle();
        expect(shown(outbox)).toEqual([['Hello', 'later']]);
        await vi.advanceTimersByTimeAsync(5_000);
        expect(arrived()).toEqual(['Hello', 'Hello']);
        expect(kept.size).toBe(0);
    });
});

describe('a message the server does not take', () => {
    beforeEach(() => {
        sendMessage.mockImplementation(async ({ body }) => {
            if (body === 'Too long') throw new ServerRefusedError('That message is too long', 400, null);
        });
    });

    it('is said to have failed, holds up no other, and is tried again only when asked', async () => {
        const outbox = await open();
        outbox.send(saying('Too long', HERE, ['rope.png']));
        outbox.send(saying('After it'));
        outbox.send(saying('Another', ELSEWHERE));
        await settle();
        expect(refused).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ message: 'That message is too long' }));
        expect(shown(outbox)).toEqual([['Too long', 'failed'], ['After it', 'waiting']]);
        expect(arrived().sort()).toEqual(['After it', 'Another', 'Too long']);
        comeBack();
        await vi.advanceTimersByTimeAsync(5 * 60_000);
        expect(arrived()).toHaveLength(3);

        // Not even by opening the app again.
        close!();
        const again = await open();
        expect(shown(again)).toEqual([['Too long', 'failed']]);
        expect(arrived()).toHaveLength(3);
        sendMessage.mockResolvedValue(undefined);
        again.tryAgain(again.waitingIn(HERE, [])[0]!.id);
        await settle();
        expect(arrived()).toHaveLength(4);
        expect(kept.size).toBe(0);
    });

    it('does not put its files up twice', async () => {
        const outbox = await open();
        outbox.send(saying('Too long', HERE, ['rope.png']));
        await settle();
        outbox.tryAgain(outbox.waitingIn(HERE, [])[0]!.id);
        await settle();
        expect(upload).toHaveBeenCalledOnce();
    });
});

it('leaves a message to its thread once that has it', async () => {
    const outbox = await open();
    outbox.send(saying('Hello'));
    await settle();
    const [mine] = outbox.waitingIn(HERE, []);
    expect(outbox.waitingIn(HERE, [mine as Message])).toEqual([]);
    await settle();
    // The thread shows its newest hundred, and this one is no longer among them.
    expect(outbox.waitingIn(HERE, [])).toEqual([]);
});

it('keeps what a message is about while it waits, shows it on that thing, and sends it once with it', async () => {
    const LAB = { address: 'task:00000000-0000-4000-8000-000000000001' as Address, name: 'Lab report', within: [] };
    isOnline = false;
    const before = await open();
    before.send({ ...saying('About the lab'), about: LAB });
    before.send(saying('About nothing'));
    before.send({ ...saying('Elsewhere, and about it too', ELSEWHERE), about: LAB });
    await settle();
    expect(before.waitingAbout(LAB.address, []).map(({ body, about }) => [body, about?.name])).toEqual([['About the lab', 'Lab report'], ['Elsewhere, and about it too', 'Lab report']]);
    close?.();

    // The app was closed in the meantime.
    const outbox = await open();
    sendMessage.mockClear();
    isOnline = true;
    comeBack();
    await settle();
    // Each conversation goes in its own order.
    const sentIn = (threadId: string) => sendMessage.mock.calls.filter(([message]) => message.threadId === threadId).map(([{ body, about }]) => [body, about]);
    expect(sentIn(HERE)).toEqual([['About the lab', LAB], ['About nothing', null]]);
    expect(sentIn(ELSEWHERE)).toEqual([['Elsewhere, and about it too', LAB]]);
    comeBack();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(sendMessage).toHaveBeenCalledTimes(3);
    const [sent] = outbox.waitingAbout(LAB.address, []);
    expect(outbox.waitingAbout(LAB.address, [{ clientNonce: sent!.clientNonce } as Message]).map(({ body }) => body)).toEqual(['Elsewhere, and about it too']);
});
