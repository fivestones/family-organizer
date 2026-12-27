import type { AbstractPowerSyncDatabase } from '@powersync/common';
import type { Arrival } from './schema';

// Whether what a page needs is on the device yet. Once it has been, it always is: this is about a database's first
// minutes, when someone logs in on a device that keeps nothing of theirs.

/** Whether a database has been given everything up to this part, now or in an earlier session. */
export function hasArrived(db: AbstractPowerSyncDatabase, part: Arrival): boolean {
    const status = db.currentStatus;
    return Boolean(status?.hasSynced || status?.statusForPriority?.(part)?.hasSynced);
}

/** Resolves when a database has been given everything up to this part, or after `withinMs` without. */
export function untilArrived(db: AbstractPowerSyncDatabase, part: Arrival, withinMs: number): Promise<void> {
    if (hasArrived(db, part)) return Promise.resolve();
    return new Promise((resolve) => {
        const done = () => {
            clearTimeout(timer);
            stop();
            resolve();
        };
        const timer = setTimeout(done, withinMs);
        const stop = db.registerListener({ statusChanged: () => hasArrived(db, part) && done() });
    });
}
