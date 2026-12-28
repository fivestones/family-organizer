import type { ChoreCompletionInput, NewUnitDefinition } from '@family-organizer/data';
import { changeCompletion } from '@family-organizer/data/powersync/chores';
import type { Device } from '@family-organizer/data/powersync/device';
import { deleteStoredSetting, saveStoredSetting } from '@family-organizer/data/settings/mutations';
import { addUnitDefinition } from '@family-organizer/data/units/mutations';

// The app has one device at a time, and its mutations act on that one. A test with several says which.

export const choresOn = (device: Device) => ({
    completeChore: (input: ChoreCompletionInput) => changeCompletion(device, input, true),
    reopenChore: (input: ChoreCompletionInput) => changeCompletion(device, input, false),
});

export const settingsOn = (device: Device) => ({
    save: (name: string, value: unknown) => saveStoredSetting(device, name, value),
    clear: (name: string) => deleteStoredSetting(device, name),
});

export const defineUnitOn = (device: Device, unit: NewUnitDefinition) => addUnitDefinition(device, unit);
