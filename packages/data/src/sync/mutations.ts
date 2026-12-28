import { toServerForm } from '../policy';
import { currentDevice } from '../powersync/current';
import type { Device } from '../powersync/device';
import { ensureUpdate, mutate } from '../powersync/mutate';
import { first, run, sqlFor } from '../powersync/sql';

/** Marks a refusal as seen, everywhere. */
export function dismissRefusalOn(device: Device, refusalId: string): Promise<void> {
    return mutate(device, 'dismissRefusal', async (writer) => {
        const current = await first(writer, sqlFor.selectFrom('write_refusals').selectAll().where('id', '=', refusalId));
        if (!current || current.dismissed_at !== null) return;
        const dismissedAt = device.now().toISOString();
        ensureUpdate(device, 'write_refusals', toServerForm('write_refusals', current), { dismissed_at: dismissedAt });
        await run(writer, sqlFor.updateTable('write_refusals').set({ dismissed_at: dismissedAt }).where('id', '=', refusalId));
    });
}

/** Marks a refusal as seen. */
export async function dismissRefusal(refusalId: string): Promise<void> {
    if (typeof refusalId !== 'string' || !refusalId) throw new TypeError('A refusal is dismissed by its id.');
    return dismissRefusalOn(currentDevice(), refusalId);
}
