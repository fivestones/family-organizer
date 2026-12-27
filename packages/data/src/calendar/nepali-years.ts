import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { currentDevice } from '../powersync/current';
import { recordHistory } from '../powersync/history';
import { useLiveRead } from '../powersync/live';
import { mutate } from '../powersync/mutate';
import { insertRow, readRow, updateRow } from '../powersync/rows';
import { all, asRecord, fromJson, sqlFor } from '../powersync/sql';
import type { QueryResult, ReadOptions } from '../query-result';
import { wallClock } from '../chores/family-day';
import type { Day } from '../chores/types';
import { correctionInWords, type CorrectionInWords } from './nepali-notice';
import { useCalendar } from './reads';
import { nepaliVersion, onNepaliCorrected, setNepaliYears, type NepaliYear } from './nepali';

// The Nepali calendar as the server has corrected it, and what each correction did, for the parents to see.

/** A number that is another one once the calendar has been corrected, for a screen that shows its dates to draw them again. */
export const useNepaliVersion = (): number => useSyncExternalStore(onNepaliCorrected, nepaliVersion, nepaliVersion);

/**
 * Keeps this device's Nepali calendar as the published ones are. The app's frame calls it for whoever is on the device,
 * and waits for the `true` it gives once the years held here have been read, so that no date is drawn twice.
 */
export function useNepaliYears(): boolean {
    const { db } = currentDevice();
    // Read once, the calendar is known to whoever is on the device next.
    const [isRead, setIsRead] = useState(() => nepaliVersion() > 0);
    useEffect(() => {
        let stopped = false;
        const read = async () => {
            try {
                const rows = await all(db, sqlFor.selectFrom('nepali_years').select(['year', 'month_lengths']));
                const years = rows.flatMap(({ year, month_lengths }): NepaliYear[] => {
                    const lengths = fromJson(month_lengths);
                    return year !== null && Array.isArray(lengths) ? [{ year, lengths: lengths.map(Number) }] : [];
                });
                // A database that has not been sent any yet says nothing of those there are.
                if (!stopped && years.length > 0) setNepaliYears(years);
            } finally {
                if (!stopped) setIsRead(true);
            }
        };
        void read().catch(() => undefined);
        const stopWatching = db.onChangeWithCallback({ onChange: () => void read().catch(() => undefined) }, { tables: ['nepali_years'], throttleMs: 30 });
        return () => {
            stopped = true;
            stopWatching();
        };
    }, [db]);
    return isRead;
}

/** A Nepali month as it was expected to be, or as it is. */
export interface NepaliMonthSpan {
    first: Day;
    length: number;
}
/** What a correction did, as the server writes it into `nepali_corrections.changes`. Months count from 0. */
export interface NepaliChanges {
    months: Array<{ year: number; month: number; was: NepaliMonthSpan; now: NepaliMonthSpan }>;
    /** Those of them whose calendar Nepal's committee has settled. The others can still change. */
    settled: number[];
    /**
     * Dates of events that keep to a Nepali date, and are on another day for it, or in another Nepali month: what was on
     * the 32nd of one that has 31 is on the 1st of the next. `keeps` is the date the event keeps to, and `nepaliWas` and
     * `nepaliNow` the ones it was and is on. A repeating event may have several.
     */
    moved: Array<{ itemId: string; keeps: string; nepaliWas: string; nepaliNow: string; was: Day; now: Day }>;
    /** Events that keep to their Gregorian date, beside which another Nepali one is now shown. */
    stayed: Array<{ itemId: string; day: Day; was: string; now: string }>;
}
export interface NepaliCorrection extends NepaliChanges {
    id: string;
    foundAt: string;
    confirmedBy: string | null;
    confirmedAt: string | null;
    /** The parents who have left it to the others to confirm. */
    leftBy: string[];
}

const listOf = <Entry>(value: unknown): Entry[] => (Array.isArray(value) ? (value as Entry[]) : []);
const NONE: NepaliCorrection[] = [];

/** Live. Every time dates were corrected, the latest first. Only a parent's device is sent them. */
export function useNepaliCorrections(options?: ReadOptions): QueryResult<NepaliCorrection[]> {
    return useLiveRead(
        currentDevice().db,
        ['nepali_corrections', 'nepali_corrections_left'],
        async (reader) => ({
            rows: await all(reader, sqlFor.selectFrom('nepali_corrections').selectAll().orderBy('found_at', 'desc').orderBy('id')),
            left: await all(reader, sqlFor.selectFrom('nepali_corrections_left').select(['correction_id', 'family_member_id']).orderBy('left_at')),
        }),
        ({ rows, left }) =>
            rows.map((row) => {
                const changes = asRecord(fromJson(row.changes)) ?? {};
                return {
                    id: row.id,
                    foundAt: row.found_at ?? '',
                    confirmedBy: row.confirmed_by,
                    confirmedAt: row.confirmed_at,
                    leftBy: left.flatMap(({ correction_id, family_member_id }) => (correction_id === row.id && family_member_id ? [family_member_id] : [])),
                    months: listOf<NepaliChanges['months'][number]>(changes.months),
                    settled: listOf<number>(changes.settled),
                    moved: listOf<NepaliChanges['moved'][number]>(changes.moved),
                    stayed: listOf<NepaliChanges['stayed'][number]>(changes.stayed),
                };
            }),
        NONE,
        [],
        options
    );
}

/** Live. The same, in words. None until the events are read too: without them it would say that none moved. */
export function useCorrectionsInWords(options?: ReadOptions): CorrectionInWords[] {
    const { data: corrections } = useNepaliCorrections(options);
    const { data: { items }, isLoading } = useCalendar({ enabled: corrections.length > 0 });
    const today = wallClock(new Date()).day;
    return useMemo(() => (isLoading ? [] : corrections.map((correction) => correctionInWords(correction, items, today))), [corrections, isLoading, items, today]);
}

/** A parent has seen what was corrected, which takes the notice away for every parent. */
export async function confirmNepaliCorrections(ids: readonly string[]): Promise<void> {
    const device = currentDevice();
    return mutate(device, 'confirmNepaliCorrections', async (writer) => {
        const seen = { confirmed_by: device.actor(), confirmed_at: device.now().toISOString() };
        let isNew = false;
        for (const id of ids) {
            // Another parent may have been first.
            const held = await readRow(writer, 'nepali_corrections', id);
            if (!held || held.confirmed_at !== null) continue;
            await updateRow(device, writer, 'nepali_corrections', id, seen);
            isNew = true;
        }
        if (isNew) await recordHistory(device, writer, { domain: 'calendar', actionType: 'nepali_dates_confirmed', summary: 'Confirmed the corrected Nepali dates' });
    });
}

/** A parent leaves what was corrected to the others to confirm, which takes the notice away for this parent alone. */
export async function leaveNepaliCorrections(ids: readonly string[]): Promise<void> {
    const device = currentDevice();
    return mutate(device, 'leaveNepaliCorrections', async (writer) => {
        const me = device.actor();
        for (const id of ids) {
            const held = await readRow(writer, 'nepali_corrections', id);
            if (!held || held.confirmed_at !== null || (await readRow(writer, 'nepali_corrections_left', `${id}.${me}`))) continue;
            await insertRow(device, writer, 'nepali_corrections_left', { correction_id: id, family_member_id: me, left_at: device.now().toISOString() });
        }
    });
}
