import { currentDevice } from '../powersync/current';
import type { Device } from '../powersync/device';
import { ensureInsert, mutate } from '../powersync/mutate';
import { asFlag, first, run, sqlFor } from '../powersync/sql';
import type { NewUnitDefinition } from './types';

export function addUnitDefinition(device: Device, unit: NewUnitDefinition): Promise<string> {
    return mutate(device, 'defineUnit', async (writer) => {
        // The server holds the code to be unique. Saying so here spares a refusal that would arrive later.
        const taken = await first(writer, sqlFor.selectFrom('unit_definitions').select('id').where('code', '=', unit.code));
        if (taken) throw new Error(`A unit with the code ${unit.code} already exists.`);
        const id = device.createId();
        ensureInsert(device, 'unit_definitions', { id, ...unit });
        await run(
            writer,
            sqlFor.insertInto('unit_definitions').values({
                id,
                code: unit.code,
                name: unit.name,
                symbol: unit.symbol,
                is_monetary: asFlag(unit.isMonetary),
                symbol_placement: unit.symbolPlacement,
                symbol_spacing: unit.symbolSpacing === null ? null : asFlag(unit.symbolSpacing),
                decimal_places: unit.decimalPlaces,
            })
        );
        return id;
    });
}

/** Defines a new currency or point unit and resolves to its id. A code that is already in use is refused. */
export const defineUnit = async (unit: NewUnitDefinition): Promise<string> => addUnitDefinition(currentDevice(), unit);
