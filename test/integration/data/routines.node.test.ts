import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { removeRoutine, saveRoutine, validateRoutineDraft, type Principal, type RoutineDraft } from '@family-organizer/data';
import { readRoutines, toRoutines } from '@family-organizer/data/chores/board';
import { WriteRefusedError } from '@family-organizer/data/powersync/mutate';
import { household, type Household } from '@/test/utils/data-area';
import { DANA, DISHES, ELI, FAY, LAUNDRY, seedFamily } from '@/test/utils/family-fixture';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';

// Routines as the routine manager makes, changes and removes them, through the real upload route into a real
// Postgres.

const parent: Principal = { type: 'parent', familyMemberId: DANA };
const eli: Principal = { type: 'kid', familyMemberId: ELI };

let server: TestDatabase;
let home: Household;
beforeEach(async () => {
    server = await createTestDatabase();
    await seedFamily(server);
    home = household(() => server);
});
afterEach(async () => {
    await home.close();
    await server.close();
});

const onServer = async <Row = Record<string, any>>(text: string, params: unknown[] = []) => (await server.sql.query<Row>(text, params as any[])).rows;

function draft(overrides: Partial<RoutineDraft> = {}): RoutineDraft {
    return { name: 'Morning', onStepOverrun: 'wait', steps: [], newStepAssigneeIds: [], newStepRrule: 'RRULE:FREQ=DAILY', newStepTiming: { mode: 'anytime' }, ...overrides };
}

describe('a routine', () => {
    it('is made from chores there already are, in the order given, folding in only those asked', async () => {
        const device = await home.deviceFor(parent);
        const { routineId, createdChoreIds } = await saveRoutine(
            draft({
                steps: [
                    { choreId: LAUNDRY, hideFromDayList: true },
                    { choreId: DISHES, hideFromDayList: false },
                ],
            })
        );
        expect(createdChoreIds).toEqual([]);

        expect(await home.sync(device)).toEqual([{ ok: true }]);
        expect(await onServer(`SELECT name, on_step_overrun, sort_order FROM routines`)).toEqual([{ name: 'Morning', on_step_overrun: 'wait', sort_order: 0 }]);
        expect(await onServer(`SELECT chore_id, position FROM routine_steps ORDER BY position`)).toEqual([
            { chore_id: LAUNDRY, position: 0 },
            { chore_id: DISHES, position: 1 },
        ]);
        expect(await onServer(`SELECT id, hide_from_day_list FROM chores ORDER BY sort_order, id`)).toEqual([
            { id: DISHES, hide_from_day_list: false },
            { id: LAUNDRY, hide_from_day_list: true },
        ]);
        expect(toRoutines(await readRoutines(device.device.db))).toMatchObject([{ id: routineId, name: 'Morning', choreIds: [LAUNDRY, DISHES] }]);
    });

    it('makes a chore for each typed step, for those chosen, on the days chosen, folded in', async () => {
        const device = await home.deviceFor(parent, { now: '2026-03-09T07:00:00.000Z' });
        const { createdChoreIds } = await saveRoutine(
            draft({
                steps: [
                    { title: ' Brush teeth ', durationMins: 2.5, hideFromDayList: true },
                    { choreId: DISHES, hideFromDayList: false },
                    { title: 'Vitamins', durationMins: null, hideFromDayList: true },
                ],
                newStepAssigneeIds: [ELI, FAY],
                newStepRrule: 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
            })
        );
        expect(createdChoreIds).toHaveLength(2);

        expect(await home.sync(device)).toEqual([{ ok: true }]);
        const made = await onServer(
            `SELECT title, start_date::text, rrule, estimated_duration_secs, hide_from_day_list, timing_mode, assignee_ids FROM chores JOIN chore_versions ON chore_id = id WHERE id = ANY($1) ORDER BY sort_order`,
            [createdChoreIds]
        );
        expect(made).toEqual([
            { title: 'Brush teeth', start_date: '2026-03-09', rrule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', estimated_duration_secs: 150, hide_from_day_list: true, timing_mode: 'anytime', assignee_ids: [ELI, FAY] },
            { title: 'Vitamins', start_date: '2026-03-09', rrule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', estimated_duration_secs: null, hide_from_day_list: true, timing_mode: 'anytime', assignee_ids: [ELI, FAY] },
        ]);
        expect((await onServer(`SELECT chore_id FROM routine_steps ORDER BY position`)).map((row) => row.chore_id)).toEqual([createdChoreIds[0], DISHES, createdChoreIds[1]]);
    });

    it('gives the chores it makes the time of day chosen, and leaves a chore there already at its own', async () => {
        const device = await home.deviceFor(parent);
        const { createdChoreIds } = await saveRoutine(
            draft({
                steps: [
                    { title: 'Brush teeth', hideFromDayList: true },
                    { choreId: DISHES, hideFromDayList: false },
                ],
                newStepAssigneeIds: [ELI],
                newStepTiming: { mode: 'named_window', windowKey: 'morning' },
            })
        );

        expect(await home.sync(device)).toEqual([{ ok: true }]);
        const timing = (id: string) => onServer(`SELECT timing_mode, timing_window_key FROM chores WHERE id = $1`, [id]);
        expect(await timing(createdChoreIds[0]!)).toEqual([{ timing_mode: 'named_window', timing_window_key: 'morning' }]);
        expect(await timing(DISHES)).toEqual([{ timing_mode: 'anytime', timing_window_key: null }]);
    });

    it('is changed in place: renamed, reordered, a step dropped, its chore kept', async () => {
        const device = await home.deviceFor(parent);
        const { routineId } = await saveRoutine(
            draft({
                steps: [
                    { choreId: DISHES, hideFromDayList: true },
                    { choreId: LAUNDRY, hideFromDayList: true },
                ],
            })
        );
        await saveRoutine(draft({ id: routineId, name: 'School mornings', onStepOverrun: 'advance', steps: [{ choreId: LAUNDRY, hideFromDayList: false }] }));

        expect(await home.sync(device)).toEqual([{ ok: true }, { ok: true }]);
        expect(await onServer(`SELECT name, on_step_overrun FROM routines`)).toEqual([{ name: 'School mornings', on_step_overrun: 'advance' }]);
        expect(await onServer(`SELECT chore_id, position FROM routine_steps`)).toEqual([{ chore_id: LAUNDRY, position: 0 }]);
        expect(await onServer(`SELECT count(*)::int AS chores FROM chores`)).toEqual([{ chores: 2 }]);
        expect(await onServer(`SELECT hide_from_day_list FROM chores WHERE id = $1`, [LAUNDRY])).toEqual([{ hide_from_day_list: false }]);
    });

    it('goes with its steps when removed, and every chore stays', async () => {
        const device = await home.deviceFor(parent);
        const first = await saveRoutine(draft({ steps: [{ choreId: DISHES, hideFromDayList: true }] }));
        const second = await saveRoutine(draft({ name: 'Bedtime', steps: [{ choreId: LAUNDRY, hideFromDayList: false }] }));
        await removeRoutine(first.routineId);

        expect(await home.sync(device)).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
        expect(await onServer(`SELECT id, name, sort_order FROM routines`)).toEqual([{ id: second.routineId, name: 'Bedtime', sort_order: 1 }]);
        expect(await onServer(`SELECT chore_id FROM routine_steps`)).toEqual([{ chore_id: LAUNDRY }]);
        expect(await onServer(`SELECT count(*)::int AS chores FROM chores`)).toEqual([{ chores: 2 }]);
    });

    it('is a parent’s to make', async () => {
        await home.deviceFor(eli);
        await expect(saveRoutine(draft({ steps: [{ choreId: DISHES, hideFromDayList: false }] }))).rejects.toBeInstanceOf(WriteRefusedError);
    });

    it('is refused, with what to fix, when the draft is not ready', async () => {
        await home.deviceFor(parent);
        expect(validateRoutineDraft(draft({ name: ' ' }))).toBe('Give the routine a name.');
        expect(validateRoutineDraft(draft())).toBe('Add at least one step.');
        expect(validateRoutineDraft(draft({ steps: [{ title: '', hideFromDayList: true }], newStepAssigneeIds: [ELI] }))).toBe('Every new step needs a name.');
        expect(validateRoutineDraft(draft({ steps: [{ title: 'Teeth', durationMins: 0, hideFromDayList: true }], newStepAssigneeIds: [ELI] }))).toMatch(/more than zero/);
        expect(validateRoutineDraft(draft({ steps: [{ title: 'Teeth', hideFromDayList: true }] }))).toBe('Choose who the new steps are for.');
        expect(
            validateRoutineDraft(
                draft({
                    steps: [
                        { choreId: DISHES, hideFromDayList: false },
                        { choreId: DISHES, hideFromDayList: false },
                    ],
                })
            )
        ).toBe('A chore can only appear once in a routine.');
        await expect(saveRoutine(draft())).rejects.toThrow('Add at least one step.');
    });
});
