import { taskStatusLabel } from '../tasks/progress';
import type { TaskWorkflowState } from '../tasks/types';
import { repeatsInWords } from '../calendar/repeats';
import { whenIs } from '../calendar/occurrences';
import { dayName } from '../chores/family-day';
import type { Day } from '../chores/types';
import { isAddress, readAddress, TIME_OF, type Address, type Pointer, type ThingKind, type ThingPage, type TimeKind } from './address';
import { eventAt, nameOf, waysUp, withinOf, type ThingRows, type Way } from './ways-up';

/** Something in the app as it is now, for a label that points at it. */
export interface Thing {
    address: Address;
    /** `null` for a kind this version of the app does not know yet. */
    kind: ThingKind | null;
    id: string;
    /** Of one time of something. */
    day?: Day;
    name: string;
    /** Its name where nothing stands under it to tell one time from another: "Soccer, Sat, Mar 6". */
    inFull: string;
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
    /** For one time of something that is still there: the thing itself, every time. */
    everyTime: Pointer | null;
}

const GO_TO_PAGE: Record<ThingPage, string> = { tasks: 'Open Tasks', chores: 'Open Chores', calendar: 'Open the calendar', money: 'Open Finance' };

/** A name with the day of one time of something. */
export const inFull = (name: string, day: Day | undefined): string => (day ? `${name}, ${dayName(day, 'short')}` : name);

function everyTimeOf(kind: ThingKind, id: string, rows: ThingRows): Pointer | null {
    if (!(kind in TIME_OF)) return null;
    const address: Address = `${TIME_OF[kind as TimeKind]}:${id}`;
    const name = nameOf(address, rows);
    return name === null ? null : { address, name, within: withinOf(address, rows) };
}

/** What a pointer points at, from the rows there are. */
export function describeThing({ address, name, within }: Pointer, rows: ThingRows): Thing {
    const read = readAddress(address);
    if (!read) return { address, kind: null, id: '', name, inFull: name, under: '', isDeleted: false, opens: false, goThere: '', ways: [], within: within.filter(isAddress), everyTime: null };
    const { kind, id, day } = read;
    const now = nameOf(address, rows);
    const common = { address, kind, id, day, inFull: inFull(now ?? name, day), ways: waysUp(address, rows, within), within: withinOf(address, rows, within), everyTime: everyTimeOf(kind, id, rows) };
    // A date may be off the calendar while the event goes on: it was taken out, or the event was moved to other days.
    if (now === null) return { ...common, name, under: day ? `${dayName(day, 'short')} · ${common.everyTime ? 'Not on the calendar now' : 'Deleted'}` : 'Deleted', isDeleted: true, opens: false, goThere: '' };
    const isThere = { ...common, name: now, isDeleted: false, opens: true };
    if (kind === 'chore' || kind === 'chore_on') return { ...isThere, under: rows.standing?.get(address) ?? (day ? dayName(day, 'short') : ''), goThere: 'Open in Chores' };
    if (kind === 'event' || kind === 'event_on') {
        const event = eventAt(address, rows)!;
        return { ...isThere, under: (kind === 'event' && repeatsInWords(event)) || whenIs(event), goThere: 'Show on the calendar' };
    }
    if (kind === 'all') return { ...isThere, under: '', goThere: GO_TO_PAGE[id as ThingPage] };
    if (kind === 'series') return { ...isThere, under: 'Task series', goThere: `Open ${now}` };
    const task = rows.tasks.get(kind === 'task' ? id : rows.files.get(id)!.taskId);
    const series = task ? nameOf(`series:${task.seriesId}`, rows) : null;
    const under = kind === 'task' ? [series, taskStatusLabel(task!.state as TaskWorkflowState)] : [task?.title, series];
    return { ...isThere, under: under.filter(Boolean).join(' · '), goThere: series ? `Open in ${series}` : 'Open' };
}

/** A pointer at a thing as it is now, for a message that is about it. */
export const pointerAt = ({ address, name, within }: Pointer): Pointer => ({ address, name, within });
