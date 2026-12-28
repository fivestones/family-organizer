import { currentDevice } from '../powersync/current';
import { useLiveRead } from '../powersync/live';
import type { ClientDatabase } from '../powersync/schema';
import { all, flag, optionalFlag, sqlFor } from '../powersync/sql';
import type { QueryResult, ReadOptions } from '../query-result';
import type { UnitDefinition } from './types';

type UnitRow = ClientDatabase['unit_definitions'];

const EMPTY_UNITS: UnitDefinition[] = [];

function toUnitDefinition(row: UnitRow): UnitDefinition {
    return {
        id: row.id,
        code: row.code ?? '',
        name: row.name ?? '',
        symbol: row.symbol ?? '',
        isMonetary: flag(row.is_monetary),
        symbolPlacement: row.symbol_placement === 'before' || row.symbol_placement === 'after' ? row.symbol_placement : null,
        symbolSpacing: optionalFlag(row.symbol_spacing),
        decimalPlaces: row.decimal_places,
    };
}

/** Live. Every currency and point unit the family has defined, ordered by code. */
export function useUnitDefinitions(options?: ReadOptions): QueryResult<UnitDefinition[]> {
    return useLiveRead(
        currentDevice().db,
        ['unit_definitions'],
        (reader) => all<UnitRow>(reader, sqlFor.selectFrom('unit_definitions').selectAll().orderBy('code')),
        (rows) => rows.map(toUnitDefinition),
        EMPTY_UNITS,
        [],
        options
    );
}
