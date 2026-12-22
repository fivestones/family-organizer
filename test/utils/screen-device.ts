import type { Principal } from '@family-organizer/data';
import { bindDevice } from '@family-organizer/data/powersync';
import { openTestDevice, type TestDevice, type TestServer } from './device';

// A device under a screen, for component tests of the app on PowerSync: the screen's own hooks, reading a real local
// database that has synced. A test puts rows on it with `receive`, as sync would, and the screen follows.

export async function openScreenDevice(principal: Principal, options: { now?: string; server?: TestServer } = {}): Promise<TestDevice> {
    const opened = await openTestDevice(principal, options);
    // Nothing here connects to a sync service, so the database is told that it has finished its first sync.
    Object.defineProperty(opened.device.db, 'currentStatus', { value: { hasSynced: true, connected: true, dataFlowStatus: {} }, configurable: true });
    bindDevice(opened.device);
    return opened;
}
