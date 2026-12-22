import { currentDevice } from '../powersync/current';
import { readChore, writeCompletion } from '../powersync/chores';
import { mutate } from '../powersync/mutate';
import { dayToDate, isDay } from './family-day';
import { assigneesOn, isDone } from './schedule';
import type { Chore, ChoreCompletion, Day } from './types';
import { termsOn } from './versions';

/** A shared job still gives each participant their own completion and history entry. */
export async function completeJointChore(input: { choreId: string; memberIds: string[]; day: Day; recorder: string; earlyFor?: Day }) {
    const device = currentDevice();
    if (device.principal.type !== 'parent' || device.principal.familyMemberId !== input.recorder) throw new Error('Sign in again as the reviewing parent.');
    if (!isDay(input.day)) throw new Error('Choose a valid day.');
    return mutate(device, 'completeJointChore', async (writer) => {
        const chore = await readChore(writer, input.choreId);
        const terms = chore && termsOn(chore, input.day);
        if (!chore || !terms?.isJoint || terms.isUpForGrabs) throw new Error('Only a joint chore can be marked together.');
        const eligible = assigneesOn(chore, dayToDate(input.day));
        const completed: string[] = [];
        for (const memberId of Array.from(new Set(input.memberIds))) {
            if (!eligible.includes(memberId)) continue;
            const result = await writeCompletion(
                device,
                writer,
                { memberId, choreId: input.choreId, day: input.day, earlyFor: input.earlyFor, markedBy: input.recorder },
                true
            );
            if (result.status === 'completed') completed.push(memberId);
        }
        return completed;
    });
}

export function reviewDay(chores: readonly Chore[], completions: readonly ChoreCompletion[], day: Day) {
    const date = dayToDate(day);
    const result = { pending: [] as string[], missed: [] as string[], done: [] as string[] };
    for (const chore of chores) {
        const marks = completions.filter((c) => c.choreId === chore.id && c.dateDue === day);
        const assigned = assigneesOn(chore, date);
        if (termsOn(chore, day).isUpForGrabs) {
            if (marks.some(isDone)) result.done.push(chore.id);
            continue;
        }
        for (const id of assigned) {
            const mark = marks.find((c) => c.completedBy === id);
            result[mark && isDone(mark) ? 'done' : mark?.notDone ? 'missed' : 'pending'].push(chore.id);
        }
    }
    return result;
}
