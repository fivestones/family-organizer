import { taskStatusLabel } from '../tasks/progress';
import type { TaskWorkflowState } from '../tasks/types';
import { isAddress, readAddress, type Address, type Pointer, type ThingKind, type ThingPage } from './address';
import { nameOf, waysUp, withinOf, type ThingRows, type Way } from './ways-up';

/** Something in the app as it is now, for a label that points at it. */
export interface Thing {
    address: Address;
    /** `null` for a kind this version of the app does not know yet. */
    kind: ThingKind | null;
    id: string;
    name: string;
    /** Where it belongs and how it stands: "Biology · Needs review". */
    under: string;
    isDeleted: boolean;
    /** Whether there is anything to open. */
    opens: boolean;
    /** What leads to the page it is on: "Open in Biology". */
    goThere: string;
    ways: Way[];
    /** Everything it is in, the nearest first. */
    within: readonly Address[];
}

const GO_TO_PAGE: Record<ThingPage, string> = { tasks: 'Open Tasks', chores: 'Open Chores', calendar: 'Open the calendar', money: 'Open Finance' };

/** What a pointer points at, from the rows there are. */
export function describeThing({ address, name, within }: Pointer, rows: ThingRows): Thing {
    const read = readAddress(address);
    if (!read) return { address, kind: null, id: '', name, under: '', isDeleted: false, opens: false, goThere: '', ways: [], within: within.filter(isAddress) };
    const { kind, id } = read;
    const now = nameOf(address, rows);
    const common = { address, kind, id, ways: waysUp(address, rows, within), within: withinOf(address, rows, within) };
    if (now === null) return { ...common, name, under: 'Deleted', isDeleted: true, opens: false, goThere: '' };
    const isThere = { ...common, name: now, isDeleted: false, opens: true };
    if (kind === 'all') return { ...isThere, under: '', goThere: GO_TO_PAGE[id as ThingPage] };
    if (kind === 'series') return { ...isThere, under: 'Task series', goThere: `Open ${now}` };
    const task = rows.tasks.get(kind === 'task' ? id : rows.files.get(id)!.taskId);
    const series = task ? nameOf(`series:${task.seriesId}`, rows) : null;
    const under = kind === 'task' ? [series, taskStatusLabel(task!.state as TaskWorkflowState)] : [task?.title, series];
    return { ...isThere, under: under.filter(Boolean).join(' · '), goThere: series ? `Open in ${series}` : 'Open' };
}

/** A pointer at a thing as it is now, for a message that is about it. */
export const pointerAt = ({ address, name, within }: Pointer): Pointer => ({ address, name, within });
