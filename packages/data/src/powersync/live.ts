import { useEffect, useRef, useState } from 'react';
import type { AbstractPowerSyncDatabase } from '@powersync/common';
import type { QueryResult, ReadOptions } from '../query-result';
import { hasArrived } from './arrival';
import { arrivalOf } from './schema';
import type { Reader } from './sql';

/**
 * A live read. `read` runs every query it needs inside one read transaction, so what it returns is the database
 * at one moment, and it runs again whenever one of `tables` changes, whether from a write here or from sync.
 * `shape` turns what was read into what the screen is given, and is only called when what was read has changed,
 * so the result keeps its identity until then.
 *
 * It reports loading until this person's database has once been given these tables: a new device shows that it is
 * loading, not an empty family. It waits for these alone, so a page is there before the rest of the data is.
 */
export function useLiveRead<Raw, Result>(
    db: AbstractPowerSyncDatabase,
    tables: readonly string[],
    read: (reader: Reader) => Promise<Raw>,
    shape: (raw: Raw) => Result,
    empty: Result,
    dependencies: readonly unknown[],
    options?: ReadOptions
): QueryResult<Result> {
    const enabled = options?.enabled !== false;
    const [state, setState] = useState<{ data: Result; error: Error | undefined; settled: boolean }>({ data: empty, error: undefined, settled: false });
    // `read` and `shape` are new functions on every render; the latest are used without restarting the watch.
    const latest = useRef({ read, shape });
    latest.current = { read, shape };

    useEffect(() => {
        if (!enabled) {
            setState({ data: empty, error: undefined, settled: false });
            return undefined;
        }
        let stopped = false;
        let running = false;
        let stale = false;
        let lastRead: string | null = null;
        const part = arrivalOf(tables);
        // What was read before the tables were here says nothing, so it is the read after that which settles it.
        let isHere = hasArrived(db, part);

        const refresh = async () => {
            if (running) {
                stale = true;
                return;
            }
            running = true;
            try {
                do {
                    stale = false;
                    const settled = isHere;
                    const raw = await db.readTransaction((transaction) => latest.current.read(transaction));
                    if (stopped) return;
                    const signature = JSON.stringify(raw);
                    if (signature !== lastRead) {
                        lastRead = signature;
                        setState({ data: latest.current.shape(raw), error: undefined, settled });
                    } else {
                        setState((previous) => (previous.settled === settled && !previous.error ? previous : { ...previous, error: undefined, settled }));
                    }
                } while (stale && !stopped);
            } catch (error) {
                if (!stopped) setState((previous) => ({ ...previous, error: error instanceof Error ? error : new Error(String(error)), settled: true }));
            } finally {
                running = false;
            }
        };

        void refresh();
        const stopWatching = db.onChangeWithCallback({ onChange: () => void refresh() }, { tables: [...tables], throttleMs: 30 });
        const stopWaiting = isHere
            ? undefined
            : db.registerListener({
                  statusChanged: () => {
                      if (isHere || !hasArrived(db, part)) return;
                      isHere = true;
                      void refresh();
                  },
              });
        return () => {
            stopped = true;
            stopWatching();
            stopWaiting?.();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [db, enabled, ...dependencies]);

    return { data: state.data, isLoading: !enabled || !state.settled, error: state.error };
}
