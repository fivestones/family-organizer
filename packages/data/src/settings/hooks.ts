import { useMemo } from 'react';
import { currentDevice } from '../powersync/current';
import { useLiveRead } from '../powersync/live';
import { all, fromJson, sqlFor } from '../powersync/sql';
import type { QueryResult, ReadOptions } from '../query-result';
import { SETTING_DEFINITIONS } from './definitions';
import type { SettingKey, SettingValues } from './types';

// A setting is one row: its name is the row's id, and its value a JSON document.

type SettingRow = { id: string; value: string | null };

/** One stored setting, as it sits in the database. */
export interface StoredSetting {
    name: string;
    /** The stored value, parsed from JSON. */
    value: unknown;
}

const NOT_STORED = { value: undefined as unknown };
const EMPTY_SETTINGS: readonly StoredSetting[] = [];

/** Live. One household setting, or its default when the family has never saved it. */
export function useSetting<K extends SettingKey>(key: K, options?: ReadOptions): QueryResult<SettingValues[K]> {
    const definition = SETTING_DEFINITIONS[key];
    const stored = useLiveRead(
        currentDevice().db,
        ['settings'],
        (reader) => all<SettingRow>(reader, sqlFor.selectFrom('settings').select(['id', 'value']).where('id', '=', definition.name)),
        ([row]) => ({ value: row ? fromJson(row.value) ?? undefined : undefined }),
        NOT_STORED,
        [definition.name],
        options
    );
    const data = useMemo(() => definition.decode(stored.data.value), [definition, stored.data]);
    return { data, isLoading: stored.isLoading, error: stored.error };
}

/** Live. Every stored setting exactly as stored, for the screen that lists them raw. */
export function useStoredSettings(options?: ReadOptions): QueryResult<readonly StoredSetting[]> {
    return useLiveRead(
        currentDevice().db,
        ['settings'],
        (reader) => all<SettingRow>(reader, sqlFor.selectFrom('settings').select(['id', 'value']).orderBy('id')),
        (rows): readonly StoredSetting[] => rows.map((row) => ({ name: row.id, value: fromJson(row.value) ?? undefined })),
        EMPTY_SETTINGS,
        [],
        options
    );
}
