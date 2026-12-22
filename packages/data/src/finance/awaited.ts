import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { currentDevice } from '../powersync/current';
import type { Device } from '../powersync/device';
import { useLiveRead } from '../powersync/live';
import type { Reader } from '../powersync/sql';
import type { FinanceRequest, FinanceResult } from './types';

// Money this device has asked the server to move, whose new balance it has not been sent yet. The server answers a
// deposit at once, and the balance follows by sync, so for a moment an envelope looks emptier than it is. The answer
// names the ledger row that was written. A transaction reaches a device whole, so when that row is here, so is the
// balance.

/** Each ledger row still to come, with the envelopes it is about. */
type Awaited = ReadonlyMap<string, readonly string[]>;

const NONE: Awaited = new Map();
// By device, which is one person's database: nobody waits for what someone else asked for.
const awaited = new WeakMap<Device, Awaited>();
const listeners = new Set<() => void>();

function set(device: Device, next: Awaited): void {
    awaited.set(device, next);
    listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** Which envelopes a request's money goes into or comes out of, when its answer names the ledger row it wrote. */
export function envelopesMoved(request: FinanceRequest): string[] {
    switch (request.operation) {
        case 'deposit':
        case 'withdraw':
            return [request.envelopeId];
        case 'transfer':
        case 'transfer-person':
            return [request.sourceEnvelopeId, request.destinationEnvelopeId];
        default:
            return [];
    }
}

/** Notes what the server said it wrote, until it has arrived here. */
export function awaitBalances(device: Device, request: FinanceRequest, result: FinanceResult): void {
    const envelopes = envelopesMoved(request);
    if (typeof result !== 'string' || envelopes.length === 0) return;
    set(device, new Map([...Array.from(awaited.get(device) ?? NONE), [result, envelopes]]));
}

/** Which of some ledger rows this device has. */
export async function readArrived(reader: Reader, ids: readonly string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const rows = await reader.getAll<{ id: string }>(`SELECT id FROM allowance_transactions WHERE id IN (${ids.map(() => '?').join(', ')})`, [...ids]);
    return rows.map((row) => row.id);
}

const NOTHING: string[] = [];

/** Live. Envelopes this device has just moved money in or out of, whose new balance has not reached it yet. */
export function useAwaitedEnvelopes(): ReadonlySet<string> {
    const device = currentDevice();
    const read = () => awaited.get(device) ?? NONE;
    const pending = useSyncExternalStore(subscribe, read, read);
    const ids = useMemo(() => Array.from(pending.keys()), [pending]);
    const arrived = useLiveRead(device.db, ['allowance_transactions'], (reader) => readArrived(reader, ids), (rows) => rows, NOTHING, [ids.join()], { enabled: ids.length > 0 }).data;

    useEffect(() => {
        const now = awaited.get(device) ?? NONE;
        if (!arrived.some((id) => now.has(id))) return;
        set(device, new Map(Array.from(now).filter(([id]) => !arrived.includes(id))));
    }, [arrived, device]);

    return useMemo(() => new Set(Array.from(pending).flatMap(([id, envelopes]) => (arrived.includes(id) ? [] : envelopes))), [arrived, pending]);
}
