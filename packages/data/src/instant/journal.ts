import { areWritesPaused, WritesPausedError } from '../session/freeze';
import { describeOperations, type InstantOperation, type Journal } from '../session/journal';

// Hooks the journal, and the pause on changes, into InstantDB's own client. About fifty places in the app hand it a
// transaction, and all of them come through here. It reaches into the client's insides, which is why the client's
// version is pinned: test/contracts/instant-journal.contract.dom.test.ts fails if a new one is built differently.

type Settled = 'synced' | 'enqueued' | 'error' | 'timeout';
interface PendingMutation {
    created?: number;
    error?: unknown;
}
export interface InstantReactor {
    status: string;
    pushTx(chunks: unknown): Promise<unknown>;
    _sendMutation(eventId: string, mutation: PendingMutation): void;
    _finishTransaction(status: Settled, eventId: string, error?: unknown): void;
    _pendingMutations(): Map<string, PendingMutation>;
    kv: { waitForKeyToLoad(key: string): Promise<unknown> };
}

/** A line older than this that InstantDB is no longer holding was neither confirmed nor refused where we could see. */
const LOST_AFTER_MS = 10 * 60 * 1000;

const operationsOf = (chunks: unknown): InstantOperation[] => (Array.isArray(chunks) ? chunks : [chunks]).flatMap((chunk) => (chunk as { __ops?: InstantOperation[] } | null)?.__ops ?? []);

/** To be done as soon as the client is made, before it has read what it was holding from before. */
export function attachJournal(db: unknown, journal: Journal, person: () => string | null): void {
    const reactor = (db as { core: { _reactor: InstantReactor } }).core._reactor;
    let connectedSince: number | null = null;
    // Everything from handing over a transaction to sending it happens in one go, so what is being said now is this.
    let saying: string | null = null;

    const pushTx = reactor.pushTx;
    reactor.pushTx = (chunks) => {
        if (areWritesPaused()) return Promise.reject(new WritesPausedError());
        saying = describeOperations(operationsOf(chunks));
        try {
            return pushTx.call(reactor, chunks);
        } finally {
            saying = null;
        }
    };

    const send = reactor._sendMutation;
    reactor._sendMutation = (eventId, mutation) => {
        // A change held from before is sent again when the client starts, and has its line already, unless it was made
        // by a build that kept none.
        if (!mutation.error && !journal.line(eventId)) {
            journal.write({ id: eventId, at: new Date(mutation.created ?? Date.now()).toISOString(), by: person(), what: saying ?? 'A change', state: 'waiting' });
        }
        send.call(reactor, eventId, mutation);
    };

    const finish = reactor._finishTransaction;
    reactor._finishTransaction = (status, eventId, error) => {
        const line = journal.line(eventId);
        if (line) {
            if (status === 'synced') journal.cross(eventId);
            else if (status === 'enqueued') journal.write({ ...line, state: 'kept' });
            // Whoever is waiting on it hears that it failed. If they have been told it was safe, nobody is.
            else if (line.state === 'waiting') journal.cross(eventId);
            else journal.write({ ...line, state: 'refused' });
        }
        finish.call(reactor, status, eventId, error);
    };

    journal.reconcile = async () => {
        if (reactor.status !== 'authenticated') {
            connectedSince = null;
            return;
        }
        const now = Date.now();
        connectedSince ??= now;
        // Another tab may be holding a change this one is not. Given this long with a connection, it has sent it.
        if (now - connectedSince < LOST_AFTER_MS) return;
        await reactor.kv.waitForKeyToLoad('pendingMutations');
        const held = reactor._pendingMutations();
        for (const line of journal.lines()) {
            const isOld = now - new Date(line.at).getTime() > LOST_AFTER_MS;
            if (isOld && (line.state === 'waiting' || line.state === 'kept') && !held.has(line.id)) journal.write({ ...line, state: 'unknown' });
        }
    };
}
