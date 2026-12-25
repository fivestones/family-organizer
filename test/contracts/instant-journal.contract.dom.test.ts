// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { id, init, tx } from '@instantdb/core';
import { attachJournal, type InstantReactor } from '@family-organizer/data/instant/journal';
import { setWritesPaused, WritesPausedError } from '@family-organizer/data/session/freeze';
import { Journal, leftOver } from '@family-organizer/data/session/journal';

// The journal reaches into the insides of InstantDB's client. This runs it on the real one, never connected, so that a
// version of the client that is built differently fails here and not on the family's devices.

/** What the client keeps in IndexedDB, kept in memory instead: one map per store, as a second start would find it. */
const kept = new Map<string, Map<string, unknown>>();
class MemoryStore {
    private readonly rows: Map<string, unknown>;
    constructor(appId: string, name: string) {
        const key = `${appId}/${name}`;
        if (!kept.has(key)) kept.set(key, new Map());
        this.rows = kept.get(key)!;
    }
    async getItem(key: string) {
        return this.rows.get(key) ?? null;
    }
    async setItem(key: string, value: unknown) {
        this.rows.set(key, structuredClone(value));
    }
    async multiSet(pairs: Array<[string, unknown]>) {
        pairs.forEach(([key, value]) => this.rows.set(key, structuredClone(value)));
    }
    async removeItem(key: string) {
        this.rows.delete(key);
    }
    async getAllKeys() {
        return Array.from(this.rows.keys());
    }
}

const NoNetwork = { getIsOnline: async () => false, listen: () => () => undefined };

const lines = new Map<string, string>();
const newJournal = () => new Journal({ entries: () => Array.from(lines), set: (key, value) => void lines.set(key, value), remove: (key) => void lines.delete(key) });

let appId: string;
let count = 0;
function start(person: string | null = 'eli') {
    // The client keeps one instance for an app's configuration, so another start asks for a slightly different one.
    const db = (init as any)({ appId, apiURI: `http://127.0.0.1:9/${count++}`, websocketURI: 'ws://127.0.0.1:9', devtool: false }, MemoryStore, NoNetwork);
    const journal = newJournal();
    attachJournal({ core: db }, journal, () => person);
    const reactor = db._reactor as InstantReactor & { shutdown(): void; kv: { flush(): void }; _handleReceiveError(message: object): void };
    running.push(reactor);
    return { db, journal, reactor };
}
const running: Array<{ shutdown(): void }> = [];

beforeEach(() => {
    appId = id();
    lines.clear();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
});
afterEach(() => {
    running.splice(0).forEach((reactor) => reactor.shutdown());
    setWritesPaused(false);
    vi.restoreAllMocks();
});

const chores = tx.chores as any;
const history = tx.historyEvents as any;

describe('the journal, on InstantDB’s own client', () => {
    it('writes down a change made with no connection, and keeps it until it is confirmed', async () => {
        const { db, journal, reactor } = start();
        const choreId = id();
        const result = await db.transact([chores[choreId].update({ title: 'Dishes', pin: '2468' }), history[id()].update({ summary: 'Changed “Dishes”', metadata: { pin: '2468' } })]);
        expect(result.status).toBe('enqueued');
        const [line] = journal.lines();
        expect(line).toMatchObject({ id: result.eventId, by: 'eli', what: 'Changed “Dishes”', state: 'kept' });
        expect(JSON.stringify(Array.from(lines))).not.toContain('2468');
        expect(leftOver(journal.lines(), true)).toEqual([]);

        reactor._finishTransaction('synced', result.eventId);
        expect(journal.lines()).toEqual([]);
    });

    it('keeps a change the server refuses after the screen was told it was safe', async () => {
        const { db, journal, reactor } = start();
        const { eventId } = await db.transact(chores[id()].update({ title: 'Dishes' }));
        reactor._handleReceiveError({ op: 'error', 'client-event-id': eventId, message: 'Permission denied', status: 400 });
        expect(leftOver(journal.lines(), true)).toEqual([expect.objectContaining({ id: eventId, state: 'refused', what: 'Changed a chore “Dishes”' })]);
    });

    it('leaves to the screen a change that fails while it is waiting for it', async () => {
        const { db, journal, reactor } = start();
        reactor.status = 'authenticated';
        (reactor as any)._isOnline = true;
        (reactor as any)._trySend = () => undefined;
        const answer = db.transact(chores[id()].update({ title: 'Dishes' }));
        const [line] = journal.lines();
        expect(line!.state).toBe('waiting');
        reactor._handleReceiveError({ op: 'error', 'client-event-id': line!.id, message: 'Permission denied', status: 400 });
        await expect(answer).rejects.toThrow();
        expect(journal.lines()).toEqual([]);
    });

    it('makes no change while they are paused, and holds none back for later', async () => {
        const { db, journal, reactor } = start();
        setWritesPaused(true);
        await expect(db.transact(chores[id()].update({ title: 'Dishes' }))).rejects.toBeInstanceOf(WritesPausedError);
        expect([journal.lines(), reactor._pendingMutations().size]).toEqual([[], 0]);
    });

    it('knows what was held from before, also from a build that kept no journal', async () => {
        const before = start();
        const { eventId } = await before.db.transact(chores[id()].update({ title: 'Dishes' }));
        before.reactor.kv.flush();
        await vi.waitFor(() => expect(Array.from(kept.get(`${appId}/kv`)?.keys() ?? [])).toContain('pendingMutations'));
        before.reactor.shutdown();
        lines.clear();

        const after = start(null);
        await after.reactor.kv.waitForKeyToLoad('pendingMutations');
        expect(after.journal.lines()).toEqual([expect.objectContaining({ id: eventId, what: 'A change', by: null })]);
    });

    it('finds a change that InstantDB is no longer holding, once it has been connected a while', async () => {
        const { db, journal, reactor } = start();
        const { eventId } = await db.transact(chores[id()].update({ title: 'Dishes' }));
        journal.write({ id: 'gone', at: new Date().toISOString(), by: null, what: 'Changed a chore', state: 'kept' });
        const later = Date.now() + 11 * 60_000;
        reactor.status = 'authenticated';
        await journal.reconcile();
        vi.spyOn(Date, 'now').mockReturnValue(later);
        await journal.reconcile();
        expect(leftOver(journal.lines(), true).map(({ id: lineId }) => lineId)).toEqual(['gone']);
        expect(journal.line(eventId)!.state).toBe('kept');
        // After the move there is nowhere left to send any of them.
        expect(leftOver(journal.lines(), false)).toHaveLength(2);
    });
});
