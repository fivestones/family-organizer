import { useSyncState } from '../powersync/status';
import { currentDevice } from '../powersync/current';
import { OfflineError, ServerRefusedError, waitUntilSent } from '../powersync/server';
import { requestFinance } from '../finance/mutations';
import type { AllowanceSettlementPeriod, AllowanceSettlementResult } from '../finance/types';

// Paying, putting right or skipping allowance periods, and saying a deposit already paid a reward. Only the server
// does these: it works each period out again from what it holds, and refuses one that is no longer as shown.

/**
 * Settles one member's periods, together or not at all. Whatever this device has changed is sent first, so that
 * the server works from the same ticks the page showed. Sent again with the same `requestId` after an answer that
 * never came, it is answered as before and nothing is paid twice.
 */
export async function settleAllowance(memberId: string, requestId: string, periods: AllowanceSettlementPeriod[]): Promise<AllowanceSettlementResult> {
    await waitUntilSent(currentDevice());
    return requestFinance<AllowanceSettlementResult>({ operation: 'allowance-settle', memberId, requestId, periods });
}

/** Records that a deposit already paid the fixed reward a completion won, so that no settlement pays it again. */
export async function linkAllowanceReward(completionId: string, transactionId: string): Promise<void> {
    await waitUntilSent(currentDevice());
    await requestFinance<null>({ operation: 'allowance-reward-link', completionId, transactionId });
}

/** The server was never reached, or its answer never came back: the same request may be sent again. */
export function isOfflineError(error: unknown): boolean {
    return error instanceof OfflineError;
}

/** The server refused because what was shown has changed since: the page should look again before anything is paid. */
export function isStaleSettlement(error: unknown): boolean {
    return error instanceof ServerRefusedError && error.code === 'stale';
}

export interface SettlementConnection {
    /** In touch with the sync service, so a settlement can reach the server and its result come back. */
    connected: boolean;
    /** Changes made here not yet sent: they go before any settlement. */
    pendingChanges: number;
}

/** Live. Whether this device can settle now. */
export function useSettlementConnection(): SettlementConnection {
    const { connected, pendingChanges } = useSyncState(currentDevice().db);
    return { connected, pendingChanges };
}
