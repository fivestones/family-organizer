import { useSyncState } from '../powersync/status';
import { currentDevice } from '../powersync/current';
import { OfflineError, ServerRefusedError, waitUntilSent } from '../powersync/server';
import { requestFinance } from '../finance/mutations';
import type { AllowanceScheduleInput, AllowanceSettlementPeriod, AllowanceSettlementResult, AllowanceVersionResult } from '../finance/types';

// Paying, putting right or skipping allowance periods, and saying a deposit already paid a reward. Only the server
// does these: it works each period out again from what it holds, and refuses one that is no longer as shown.

/**
 * Settles one member's periods, together or not at all. Whatever this device has changed is sent first, so that
 * the server works from the same checkoffs the page showed. Sent again with the same `requestId` after an answer that
 * never came, it is answered as before and nothing is paid twice.
 */
export async function settleAllowance(memberId: string, requestId: string, periods: AllowanceSettlementPeriod[]): Promise<AllowanceSettlementResult> {
    const device = currentDevice();
    await waitUntilSent(device);
    if (device !== currentDevice()) throw new Error('The signed-in person changed. Review the payments again.');
    return requestFinance<AllowanceSettlementResult>({ operation: 'allowance-settle', memberId, requestId, periods });
}

/** Records that a deposit already paid the fixed reward a completion won, so that no settlement pays it again. */
export async function linkAllowanceReward(completionId: string, transactionId: string): Promise<void> {
    await waitUntilSent(currentDevice());
    await requestFinance<null>({ operation: 'allowance-reward-link', completionId, transactionId });
}

/**
 * A new family payday from its start date, with the members named moving to it from schedules of their own. Refused
 * as out of date if the payday has changed since `basis`, the version the parent saw.
 */
export async function setFamilyPayday(input: { requestId: string; basis: number; schedule: AllowanceScheduleInput; inherit: string[] }): Promise<AllowanceVersionResult> {
    await waitUntilSent(currentDevice());
    return requestFinance<AllowanceVersionResult>({ operation: 'allowance-payday', ...input });
}

/**
 * A new version of a member's allowance terms, from a day: their base, or none for rewards only, and their own
 * schedule, or none for the family payday. A day already paid for is put right afterwards with a correction.
 */
export async function setAllowanceTerms(input: {
    requestId: string;
    memberId: string;
    basis: number;
    effectiveFrom: string;
    amount: number | null;
    unit: string | null;
    schedule: AllowanceScheduleInput | null;
}): Promise<AllowanceVersionResult> {
    await waitUntilSent(currentDevice());
    return requestFinance<AllowanceVersionResult>({ operation: 'allowance-terms', ...input });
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
