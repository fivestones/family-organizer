import { createChoreCompletionRecordId } from '@family-organizer/shared-core';
import { v5 as uuidv5 } from 'uuid';
import type { Day } from './types';

const NAMESPACE = '6b0f3c52-0f6e-4d57-9a3c-2f1c7be3d9a4';

/**
 * The id of the record of one person's chore on one day. It is worked out and not made up, so two devices that each
 * record it with no network make the same row, and what either does to it next finds that row.
 *
 * A chore that is up for grabs has one record a day whoever does it, so who does it is not part of its id.
 */
export function completionId(choreId: string, memberId: string, day: Day, isUpForGrabs = false): string {
    if (isUpForGrabs) return createChoreCompletionRecordId(choreId, day, true, () => '');
    return uuidv5(`${choreId}:${memberId}:${day}`, NAMESPACE);
}
