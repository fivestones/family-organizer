import { currentDevice } from '../powersync/current';
import { readChores, toChores } from '../powersync/chores';
import { mutate } from '../powersync/mutate';
import { deleteRow, insertRow, updateRow } from '../powersync/rows';
import { all, sqlFor } from '../powersync/sql';
import { isDay, dayToDate } from './family-day';
import { assigneesOn } from './schedule';
import type { Chore, Day } from './types';
import { assignedDuring } from './versions';

export interface TimeOffChange {
    groupId?: string;
    memberId: string;
    choreIds: string[];
    firstDay: Day;
    returnDay: Day;
}

/** The same proposed assignments for preview and for checking existing work at save time. */
export function withTimeOff(chore: Chore, change: TimeOffChange): Chore {
    const timeOff = (chore.timeOff ?? []).filter((t) => t.groupId !== change.groupId);
    if (change.choreIds.includes(chore.id))
        timeOff.push({
            id: 'preview',
            groupId: change.groupId ?? 'preview',
            memberId: change.memberId,
            firstDay: change.firstDay,
            returnDay: change.returnDay,
        });
    return { ...chore, timeOff };
}

/** One atomic change. An empty selection cancels this group only. */
export async function saveTimeOff(change: TimeOffChange): Promise<void> {
    const device = currentDevice();
    if (!isDay(change.firstDay) || !isDay(change.returnDay) || change.firstDay >= change.returnDay)
        throw new Error('The return date must follow the first day off.');
    const selected = new Set(change.choreIds);
    if (!change.groupId && !selected.size) throw new Error('Select at least one chore.');
    await mutate(device, 'saveTimeOff', async (writer) => {
        const group = change.groupId ?? device.createId();
        const raw = await readChores(writer);
        const previous = raw.timeOff.filter((t) => t.group_id === group);
        if ((change.groupId && !previous.length) || previous.some((t) => t.family_member_id !== change.memberId))
            throw new Error('This time off has changed. Reopen it to review.');
        const chores = toChores(raw);
        const affected = new Set([...Array.from(selected), ...previous.map((t) => t.chore_id!)]);
        const first = previous.reduce((day, t) => (t.first_day! < day ? t.first_day! : day), change.firstDay);
        for (const id of Array.from(affected)) {
            const chore = chores.find((c) => c.id === id);
            if (!chore || (selected.has(id) && !assignedDuring(chore, change.firstDay, change.returnDay).includes(change.memberId)))
                throw new Error('The assignment has changed. Check the selection.');
            const next = withTimeOff(chore, change);
            const marks = await all(
                writer,
                sqlFor
                    .selectFrom('chore_completions')
                    .select(['date_due', 'completed_by'])
                    .where('chore_id', '=', id)
                    .where('date_due', '>=', first)
                    .where('completed_at', 'is not', null)
            );
            for (const mark of marks) {
                const date = dayToDate(mark.date_due!);
                if (assigneesOn(chore, date).includes(mark.completed_by!) && !assigneesOn(next, date).includes(mark.completed_by!))
                    throw new Error('Review the existing checkoff for ' + chore.title + ' on ' + mark.date_due + ' before changing this assignment.');
            }
            const held = previous.find((t) => t.chore_id === id);
            const dates = { first_day: change.firstDay, return_day: change.returnDay };
            if (held && !selected.has(id)) await deleteRow(device, writer, 'chore_time_off', held.id);
            else if (held) await updateRow(device, writer, 'chore_time_off', held.id, dates);
            else
                await insertRow(device, writer, 'chore_time_off', {
                    id: device.createId(),
                    group_id: group,
                    chore_id: id,
                    family_member_id: change.memberId,
                    ...dates,
                });
        }
    });
}
