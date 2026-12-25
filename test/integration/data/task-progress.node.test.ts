import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { noteTask, clearTaskNote, saveDraftResponses, updateTaskProgress, updateTasksProgress, type Principal } from '@family-organizer/data';
import { readChoreSeries, readTaskSeries, toChoreSeries, toSeriesWithTasks } from '@family-organizer/data/tasks/reads';
import { household, type Household } from '@/test/utils/data-area';
import { DANA, DISHES, ELI, seedFamily } from '@/test/utils/family-fixture';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';
import { aChore } from '../../utils/chores';

// Moving a task on, on a device, carried to the server by the real upload route.

const parent: Principal = { type: 'parent', familyMemberId: DANA };
const eli: Principal = { type: 'kid', familyMemberId: ELI };
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SERIES = id(70);
const HEADING = id(71);
const CHILD_1 = id(72);
const CHILD_2 = id(73);
const ESSAY_FIELD = id(74);
const DAY = '2026-03-10';
const NOON = `${DAY}T12:00:00.000Z`;

let server: TestDatabase;
let home: Household;
beforeEach(async () => {
    server = await createTestDatabase();
    await seedFamily(server);
    await server.sql.query(`INSERT INTO task_series (id, name, family_member_id, chore_id) VALUES ($1, 'Reading', $2, $3)`, [SERIES, ELI, DISHES]);
    await server.sql.query(
        `INSERT INTO tasks (id, task_series_id, parent_task_id, title, sort_order, child_tasks_complete) VALUES
            ($1, $4, NULL, 'Chapter one', 0, false), ($2, $4, $1, 'Read it', 1, true), ($3, $4, $1, 'Summarise it', 2, true)`,
        [HEADING, CHILD_1, CHILD_2, SERIES]
    );
    await server.sql.query(`INSERT INTO task_response_fields (id, task_id, type, label, required) VALUES ($1, $2, 'rich_text', 'Summary', true)`, [ESSAY_FIELD, CHILD_2]);
    home = household(() => server);
});
afterEach(async () => {
    await home.close();
    await server.close();
});

const onServer = async <Row = Record<string, any>>(text: string, params: unknown[] = []) => (await server.sql.query<Row>(text, params as any[])).rows;
const task = (taskId: string) => onServer(`SELECT workflow_state, last_active_state, child_tasks_complete, completed_at, completed_on, deferred_until FROM tasks WHERE id = $1`, [taskId]).then((rows) => rows[0]);

describe('moving a task on', () => {
    it('marks it done for the day it showed on, records the step and the history, and moves the heading over it', async () => {
        const device = await home.deviceFor(eli, { now: NOON });

        await updateTaskProgress({ taskId: CHILD_1, nextState: 'done', day: DAY, affectedMemberId: ELI, seriesId: SERIES, choreId: DISHES });

        expect(await home.sync(device)).toEqual([{ ok: true }]);
        expect(await task(CHILD_1)).toMatchObject({ workflow_state: 'done', completed_on: DAY, completed_at: NOON });
        expect(await task(HEADING)).toMatchObject({ workflow_state: 'in_progress', last_active_state: 'in_progress', child_tasks_complete: false, completed_at: null });
        expect(await onServer(`SELECT actor_id, affected_person_id, from_state, to_state, scheduled_for, is_draft FROM task_updates`)).toEqual([
            { actor_id: ELI, affected_person_id: ELI, from_state: 'not_started', to_state: 'done', scheduled_for: DAY, is_draft: false },
        ]);
        expect(await onServer(`SELECT action_type, summary, actor_id, task_id, task_series_id, chore_id FROM history_events`)).toEqual([
            { action_type: 'task_progress_updated', summary: 'Marked "Read it" done', actor_id: ELI, task_id: CHILD_1, task_series_id: SERIES, chore_id: DISHES },
        ]);
    });

    it('finishes the heading when the last sub-task is done, and un-finishes it when one is unchecked', async () => {
        const device = await home.deviceFor(parent, { now: NOON });
        await updateTasksProgress([CHILD_1, CHILD_2], { nextState: 'done', day: DAY, affectedMemberId: ELI });
        expect(await home.sync(device)).toEqual([{ ok: true }]);
        expect(await task(HEADING)).toMatchObject({ workflow_state: 'done', child_tasks_complete: true, completed_on: DAY, completed_at: NOON });

        device.setNow(`${DAY}T13:00:00.000Z`);
        await updateTaskProgress({ taskId: CHILD_2, nextState: 'not_started', day: DAY, affectedMemberId: ELI });
        expect(await home.sync(device)).toEqual([{ ok: true }]);
        expect(await task(CHILD_2)).toMatchObject({ workflow_state: 'not_started', completed_at: null, completed_on: null });
        expect(await task(HEADING)).toMatchObject({ workflow_state: 'in_progress', child_tasks_complete: false, completed_at: null, completed_on: null });
    });

    it('puts a task back for its chore’s next day, out of the queue until then', async () => {
        const device = await home.deviceFor(parent, { now: NOON });
        await updateTaskProgress({ taskId: CHILD_1, nextState: 'blocked', day: DAY });
        await updateTaskProgress({
            taskId: CHILD_1,
            nextState: 'not_started',
            day: DAY,
            restoreTiming: 'next_scheduled',
            schedule: aChore({ startDate: '2026-03-02', rrule: 'FREQ=WEEKLY;BYDAY=MO,TH' }),
            referenceDate: new Date(`${DAY}T00:00:00Z`),
        });
        expect(await home.sync(device)).toEqual([{ ok: true }, { ok: true }]);
        expect(await task(CHILD_1)).toMatchObject({ workflow_state: 'not_started', deferred_until: '2026-03-12' });
        expect((await onServer(`SELECT summary, action_type FROM history_events ORDER BY occurred_at, action_type`)).map((row) => row.action_type)).toContain('task_restored');
    });

    it('saves a hand-in with its files, and a draft that moves nothing and goes in no history', async () => {
        const device = await home.deviceFor(eli, { now: NOON });
        const draftId = await updateTaskProgress({ taskId: CHILD_2, nextState: 'in_progress', day: DAY, isDraft: true, responseValues: [{ fieldId: ESSAY_FIELD, richTextContent: '<p>Half</p>' }] });
        const [raw] = toSeriesWithTasks(await readTaskSeries(device.device.db)).filter((entry) => entry.series.id === SERIES);
        const valueId = raw!.tasks.find((entry) => entry.id === CHILD_2)!.updates[0]!.responseValues[0]!.id;
        await saveDraftResponses(draftId, [{ fieldId: ESSAY_FIELD, existingValueId: valueId, richTextContent: '<p>All of it</p>' }]);
        await updateTaskProgress({
            taskId: CHILD_2,
            nextState: 'needs_review',
            day: DAY,
            affectedMemberId: ELI,
            note: '  Done reading  ',
            attachments: [{ id: id(80), name: 'page.png', type: 'image/png', url: 'task-update/page.png' }],
            responseValues: [{ fieldId: ESSAY_FIELD, richTextContent: '<p>Final</p>' }],
        });

        expect(await home.sync(device)).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
        expect(await task(CHILD_2)).toMatchObject({ workflow_state: 'needs_review' });
        expect(await onServer(`SELECT is_draft, note, to_state FROM task_updates ORDER BY created_at, is_draft DESC`)).toEqual([
            { is_draft: true, note: null, to_state: 'in_progress' },
            { is_draft: false, note: 'Done reading', to_state: 'needs_review' },
        ]);
        expect(await onServer(`SELECT rich_text_content FROM task_response_field_values ORDER BY rich_text_content`)).toEqual([{ rich_text_content: '<p>All of it</p>' }, { rich_text_content: '<p>Final</p>' }]);
        expect(await onServer(`SELECT name, url FROM task_update_attachments`)).toEqual([{ name: 'page.png', url: 'task-update/page.png' }]);
        expect(await onServer(`SELECT name, url FROM history_event_attachments`)).toEqual([{ name: 'page.png', url: 'task-update/page.png' }]);
        expect(await onServer(`SELECT count(*)::int AS n FROM history_events`)).toEqual([{ n: 1 }]);
    });

    it('is noted until a day or for good, and cleared', async () => {
        const device = await home.deviceFor(parent);
        await noteTask(CHILD_1, { day: '2026-03-20' });
        await noteTask(CHILD_2, 'indefinitely');
        await clearTaskNote(CHILD_2);
        expect(await home.sync(device)).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
        expect(await onServer(`SELECT id, noted_until, is_noted_indefinitely FROM tasks WHERE id IN ($1, $2) ORDER BY id`, [CHILD_1, CHILD_2])).toEqual([
            { id: CHILD_1, noted_until: '2026-03-20', is_noted_indefinitely: false },
            { id: CHILD_2, noted_until: null, is_noted_indefinitely: false },
        ]);
    });

    it('checks what it is given', async () => {
        await home.deviceFor(eli);
        await expect(updateTaskProgress({ taskId: CHILD_1, nextState: 'finished' as never, day: DAY })).rejects.toThrow('state');
        await expect(updateTaskProgress({ taskId: CHILD_1, nextState: 'done', day: '10 March' })).rejects.toThrow('YYYY-MM-DD');
        await expect(updateTaskProgress({ taskId: id(999), nextState: 'done', day: DAY })).rejects.toThrow('no longer exists');
    });
});

describe('the series on each chore', () => {
    it('are found by the chore, oldest first, leaving out a series on none', async () => {
        const later = id(74);
        await server.sql.query(`INSERT INTO task_series (id, name, chore_id, created_at) VALUES ($1, 'Later', $2, now() + interval '1 day'), ($3, 'On no chore', NULL, now())`, [later, DISHES, id(75)]);
        const device = await home.deviceFor(eli, { now: NOON });
        expect(Array.from(toChoreSeries(await readChoreSeries(device.device.db)))).toEqual([[DISHES, [SERIES, later]]]);
    });
});
