import type { Principal } from '../session/principal';

/**
 * How a value is held in a column, which decides how one that arrives from a device is checked and read.
 * A device holds every value as SQLite does: a boolean as 0 or 1, a JSON document and a list of any kind as JSON text.
 */
export type ColumnKind = 'text' | 'uuid' | 'boolean' | 'integer' | 'number' | 'day' | 'instant' | 'time' | 'json' | 'days' | 'uuids' | 'texts';

export interface ColumnRule {
    kind: ColumnKind;
    /** For text that may only be one of a few words. */
    oneOf?: readonly string[];
}

/** A row, by column name, with every value in the form the server reads it from Postgres. */
export type Row = Readonly<Record<string, unknown>>;

/**
 * Why a write was refused. The words are for code; what a person is shown is chosen where it is shown.
 *
 * - `not_allowed`: this person may not make this kind of change to this table at all.
 * - `not_yours`: the row belongs to someone else, or names someone else where it must name them.
 * - `column_not_allowed`: they may change the row, but not that part of it.
 * - `already_claimed`: someone else has already completed it.
 * - `marked_not_done`: a parent marked the chore as not done, which the device had not heard when it was checked off.
 * - `invalid`: the write is malformed: an unknown table or column, or a value of the wrong kind.
 * - `conflict`: the database would not take it, because of something another device did first.
 * - `too_large`: it changes more rows than are taken at once.
 */
export type RefusalReason = 'not_allowed' | 'not_yours' | 'column_not_allowed' | 'already_claimed' | 'marked_not_done' | 'invalid' | 'conflict' | 'too_large';

/** `null` allows the write. */
export type Verdict = RefusalReason | null;

/** What a write is settled with, besides the row as it stands. */
export interface Settling {
    /** The device made the row as new: it did not know that one stood already. */
    isNew: boolean;
    /** Whether a parent is who marked the standing completion as not done. */
    notDoneByParent: boolean;
}

export interface TablePolicy {
    /**
     * The columns that identify a row. A device knows a row by one text id: for a single key column that is its
     * value, and for two it is the pair joined by a full stop.
     */
    key: readonly string[];
    /** Every column a device may send. A column that is not here cannot be written from a device by anyone. */
    columns: Readonly<Record<string, ColumnRule>>;
    /** Columns that say, besides the key, which one row this is. One made for the same under another id is that row. */
    place?: readonly string[];
    /**
     * What a write comes to when it was made without knowing the row as it now stands, as one made with no network is:
     * the values it still has to give, which may be none, or why it is refused. What is left is judged by `update`.
     */
    settle?(principal: Principal, current: Row, sent: Row, how: Settling): { values: Row } | { refuse: RefusalReason };
    insert(principal: Principal, next: Row): Verdict;
    /** `changed` names the columns whose value in `next` differs from `current`. */
    update(principal: Principal, current: Row, next: Row, changed: readonly string[]): Verdict;
    delete(principal: Principal, current: Row): Verdict;
}
