import { getLocalDateKey } from '@family-organizer/shared-core';
import { currentDevice } from '../powersync/current';
import { useLiveRead } from '../powersync/live';
import { mutate } from '../powersync/mutate';
import { deleteRow, insertRow, updateRow } from '../powersync/rows';
import { all, first, sqlFor } from '../powersync/sql';
import type { QueryResult, ReadOptions } from '../query-result';
import { readRoutines, toRoutines } from './board';
import { writeNewChore } from './catalog';
import type { ChoreTiming, Routine, RoutineOverrunPolicy } from './types';

// The family's routines as the routine manager changes them: made, changed and removed, a parent's to do.
//
// A routine can be built two ways, and they make different kinds of step. Pointing it at chores that already exist
// is an organisational change: those chores were in the day list and stay there unless someone says otherwise.
// Typing new steps ("brush teeth", "take vitamins") makes chores whose only home is the routine, so they are folded
// into the routine's row from the start.

const NONE: Routine[] = [];

/** Live. Every routine, with its chores in order, in the family's order of routines. */
export function useRoutines(options?: ReadOptions): QueryResult<Routine[]> {
    return useLiveRead(currentDevice().db, ['routines', 'routine_steps'], readRoutines, toRoutines, NONE, [], options);
}

export interface RoutineDraftStep {
    /** The chore this step points at. Absent for a step typed into the editor, whose chore is made on save. */
    choreId?: string | null;
    /** A typed step's title. */
    title?: string | null;
    /** A typed step's time in minutes. Blank makes it untimed. */
    durationMins?: number | null;
    /** Fold the chore into the routine's row instead of listing it by itself. */
    hideFromDayList: boolean;
}

export interface RoutineDraft {
    /** The routine being edited; absent for a new one. */
    id?: string | null;
    name: string;
    onStepOverrun: RoutineOverrunPolicy;
    steps: RoutineDraftStep[];
    /** Who the chores made for typed steps are assigned to. */
    newStepAssigneeIds: string[];
    /** How the chores made for typed steps repeat; `null` means today only. */
    newStepRrule: string | null;
    /** When in the day the chores made for typed steps are due. */
    newStepTiming: ChoreTiming;
}

/** The first thing wrong with a draft, in words a parent can act on. */
export function validateRoutineDraft(draft: RoutineDraft): string | null {
    if (!draft.name.trim()) return 'Give the routine a name.';
    if (draft.steps.length === 0) return 'Add at least one step.';

    const typedSteps = draft.steps.filter((step) => !step.choreId);
    if (typedSteps.some((step) => !String(step.title || '').trim())) return 'Every new step needs a name.';
    if (typedSteps.some((step) => step.durationMins != null && !(step.durationMins > 0))) {
        return 'A step’s time must be more than zero, or left blank for no timer.';
    }
    if (typedSteps.length > 0 && draft.newStepAssigneeIds.length === 0) return 'Choose who the new steps are for.';

    const choreIds = draft.steps.map((step) => step.choreId).filter(Boolean);
    if (new Set(choreIds).size !== choreIds.length) return 'A chore can only appear once in a routine.';
    return null;
}

export interface RoutineSaveResult {
    routineId: string;
    createdChoreIds: string[];
}

/**
 * Saves a routine as the editor leaves it, in one change: the routine, a chore for each typed step, whether each
 * chore is folded into the routine's row, and the steps in their order. A step the draft no longer has leaves the
 * routine; its chore stays, and out of its last routine returns to the day list.
 */
export async function saveRoutine(draft: RoutineDraft): Promise<RoutineSaveResult> {
    const problem = validateRoutineDraft(draft);
    if (problem) throw new Error(problem);
    const device = currentDevice();

    return mutate(device, 'saveRoutine', async (writer) => {
        const now = device.now();
        const existing = draft.id ? await first(writer, sqlFor.selectFrom('routines').select('id').where('id', '=', draft.id)) : null;
        let routineId: string;
        if (existing) {
            routineId = existing.id;
            await updateRow(device, writer, 'routines', routineId, { name: draft.name.trim(), on_step_overrun: draft.onStepOverrun });
        } else {
            const places = await all(writer, sqlFor.selectFrom('routines').select('sort_order'));
            const last = places.reduce((highest, row) => Math.max(highest, row.sort_order ?? 0), -1);
            routineId = await insertRow(device, writer, 'routines', {
                id: draft.id || device.createId(),
                name: draft.name.trim(),
                on_step_overrun: draft.onStepOverrun,
                sort_order: last + 1,
                created_at: now.toISOString(),
            });
        }

        const kept = new Set(draft.steps.map((step) => step.choreId).filter((id): id is string => !!id));
        const held = await all(writer, sqlFor.selectFrom('routine_steps').select(['id', 'chore_id']).where('routine_id', '=', routineId));
        for (const step of held) if (!step.chore_id || !kept.has(step.chore_id)) await deleteRow(device, writer, 'routine_steps', step.id);
        const heldChoreIds = new Set(held.map((step) => step.chore_id));

        const createdChoreIds: string[] = [];
        let position = 0;
        for (const step of draft.steps) {
            let choreId = step.choreId || null;
            if (!choreId) {
                choreId = await writeNewChore(device, writer, {
                    title: String(step.title).trim(),
                    startDate: getLocalDateKey(now),
                    rrule: draft.newStepRrule,
                    timing: draft.newStepTiming,
                    estimatedDurationSecs: step.durationMins != null ? Math.round(step.durationMins * 60) : null,
                    hideFromDayList: step.hideFromDayList,
                    assigneeIds: draft.newStepAssigneeIds,
                });
                createdChoreIds.push(choreId);
            } else {
                const chore = await first(writer, sqlFor.selectFrom('chores').select(['id', 'hide_from_day_list']).where('id', '=', choreId));
                if (!chore) throw new Error('A chore in this routine no longer exists.');
                if ((chore.hide_from_day_list === 1) !== step.hideFromDayList) await updateRow(device, writer, 'chores', choreId, { hide_from_day_list: step.hideFromDayList });
            }

            if (heldChoreIds.has(choreId)) await updateRow(device, writer, 'routine_steps', `${routineId}.${choreId}`, { position });
            else await insertRow(device, writer, 'routine_steps', { routine_id: routineId, chore_id: choreId, position });
            position += 1;
        }

        return { routineId, createdChoreIds };
    });
}

/** Removes a routine and its steps. Every chore stays where it is; any folded into it return to the day list. */
export async function removeRoutine(routineId: string): Promise<void> {
    const device = currentDevice();
    return mutate(device, 'removeRoutine', async (writer) => {
        const steps = await all(writer, sqlFor.selectFrom('routine_steps').select('id').where('routine_id', '=', routineId));
        for (const step of steps) await deleteRow(device, writer, 'routine_steps', step.id);
        await deleteRow(device, writer, 'routines', routineId);
    });
}
