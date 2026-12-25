import type { Day } from '../chores/types';
import type { RefusalReason } from '../policy';

/** A change the server refused. It was shown on the device as done; this is how the person who made it learns it was not. */
export interface Refusal {
    id: string;
    /** Whose change it was. `null` for the shared kid session. */
    familyMemberId: string | null;
    /** The name of the mutation that made the change, such as `completeChore`. */
    mutation: string | null;
    reason: RefusalReason;
    /** The table and row the refused write was to. */
    tableName: string | null;
    rowId: string | null;
    /**
     * For a change to a checkoff, which chore and day it was, and who has done the chore since, if anyone. `null` for any
     * other change, and where this device has no record of the checkoff. `title` is `null` for a chore since removed.
     */
    checkoff: { choreId: string; title: string | null; day: Day; completedBy: string | null; completedAt: string | null } | null;
    /** ISO 8601. */
    refusedAt: string;
}
