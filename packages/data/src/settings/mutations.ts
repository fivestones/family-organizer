import { toServerForm } from '../policy';
import { currentDevice } from '../powersync/current';
import type { Device } from '../powersync/device';
import { ensureDelete, ensureInsert, ensureUpdate, mutate } from '../powersync/mutate';
import { first, run, sqlFor } from '../powersync/sql';
import { SETTING_DEFINITIONS } from './definitions';
import type { SettingKey, SettingValues } from './types';

const stored = (name: string) => sqlFor.selectFrom('settings').select(['id', 'value']).where('id', '=', name);

/** Creates or replaces the value stored under a name. */
export function saveStoredSetting(device: Device, name: string, value: unknown): Promise<void> {
    return mutate(device, 'saveSetting', async (writer) => {
        const text = JSON.stringify(value);
        const current = await first(writer, stored(name));
        if (!current) {
            ensureInsert(device, 'settings', { name, value });
            await run(writer, sqlFor.insertInto('settings').values({ id: name, value: text }));
        } else if (ensureUpdate(device, 'settings', toServerForm('settings', current), { value }).length) {
            await run(writer, sqlFor.updateTable('settings').set({ value: text }).where('id', '=', name));
        }
    });
}

/** Removes whatever is stored under a name. A name with nothing stored is not an error. */
export function deleteStoredSetting(device: Device, name: string): Promise<void> {
    return mutate(device, 'clearSetting', async (writer) => {
        const current = await first(writer, stored(name));
        if (!current) return;
        ensureDelete(device, 'settings', toServerForm('settings', current));
        await run(writer, sqlFor.deleteFrom('settings').where('id', '=', name));
    });
}

/** Saves a household setting, replacing whatever was stored. */
export const saveSetting = async <K extends SettingKey>(key: K, value: SettingValues[K]): Promise<void> => saveStoredSetting(currentDevice(), SETTING_DEFINITIONS[key].name, value);

/** Returns a household setting to its default by removing what was stored. */
export const clearSetting = async (key: SettingKey): Promise<void> => deleteStoredSetting(currentDevice(), SETTING_DEFINITIONS[key].name);
