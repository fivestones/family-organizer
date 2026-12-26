import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    addResponseField,
    addTaskAttachment,
    catchUpSeriesSchedule,
    duplicateTaskSeries,
    pullSeriesForward,
    removeResponseField,
    removeTaskAttachment,
    removeTaskSeries,
    saveTaskSeries,
    undoSeriesPullForward,
    updateTaskDetails,
    type Principal,
    type TaskNode,
    type TaskSeriesDetails,
} from '@family-organizer/data';
import { household, type Household } from '@/test/utils/data-area';
import { DANA, DISHES, ELI, seedFamily } from '@/test/utils/family-fixture';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';

// Making and changing a task series on a device, carried to the server by the real upload route.

const parent: Principal = { type: 'parent', familyMemberId: DANA };
const eli: Principal = { type: 'kid', familyMemberId: ELI };
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SERIES = id(70);
const NOW = '2026-03-10T12:00:00.000Z';

const details = (overrides: Partial<TaskSeriesDetails> = {}): TaskSeriesDetails => ({
    name: 'Reading',
    description: '',
    familyMemberId: ELI,
    choreId: DISHES,
    startDate: '2026-03-10',
    targetEndDate: null,
    workAheadAllowed: false,
    ...overrides,
});
const task = (n: number, title: string, indentationLevel = 0): TaskNode => ({ id: id(n), title, indentationLevel, isDayBreak: false });
const pause = (n: number): TaskNode => ({ id: id(n), title: '', indentationLevel: 0, isDayBreak: true });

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
const tasks = () => onServer(`SELECT id, title, sort_order, indentation_level, is_day_break, parent_task_id, child_tasks_complete, workflow_state FROM tasks ORDER BY sort_order`);

describe('saving a task series', () => {
    it('makes it with its tasks, headings and sittings, plans its end against the chore, and records it', async () => {
        const device = await home.deviceFor(parent, { now: NOW });
        const result = await saveTaskSeries(SERIES, details(), [task(1, 'Chapter one'), task(2, 'Read it', 1), pause(3), task(4, 'Chapter two')], { recordHistory: true });

        expect(result).toEqual({ created: true, structureChanged: true, metadataChanged: false, historyRecorded: true });
        expect(await home.sync(device)).toEqual([{ ok: true }]);
        expect(await onServer(`SELECT name, family_member_id, chore_id, start_date, baseline_day_break_count, planned_end_date FROM task_series`)).toEqual([
            { name: 'Reading', family_member_id: ELI, chore_id: DISHES, start_date: '2026-03-10', baseline_day_break_count: 2, planned_end_date: expect.any(String) },
        ]);
        expect(await tasks()).toEqual([
            { id: id(1), title: 'Chapter one', sort_order: 0, indentation_level: 0, is_day_break: false, parent_task_id: null, child_tasks_complete: false, workflow_state: 'not_started' },
            { id: id(2), title: 'Read it', sort_order: 1, indentation_level: 1, is_day_break: false, parent_task_id: id(1), child_tasks_complete: true, workflow_state: 'not_started' },
            { id: id(3), title: '', sort_order: 2, indentation_level: 0, is_day_break: true, parent_task_id: null, child_tasks_complete: true, workflow_state: 'not_started' },
            { id: id(4), title: 'Chapter two', sort_order: 3, indentation_level: 0, is_day_break: false, parent_task_id: null, child_tasks_complete: true, workflow_state: 'not_started' },
        ]);
        expect(await onServer(`SELECT action_type, summary, actor_id FROM history_events`)).toEqual([{ action_type: 'task_series_created', summary: 'Created task series "Reading"', actor_id: DANA }]);
    });

    it('changes only what changed, leaves where each task stands alone, and removes a task with what hangs off it', async () => {
        const device = await home.deviceFor(parent, { now: NOW });
        await saveTaskSeries(SERIES, details(), [task(1, 'Chapter one'), task(2, 'Read it', 1), task(4, 'Old')], { recordHistory: false });
        await home.sync(device);
        await server.sql.query(`UPDATE tasks SET workflow_state = 'done' WHERE id = $1`, [id(2)]);
        await server.sql.query(`INSERT INTO task_updates (id, task_id, from_state, to_state, scheduled_for) VALUES ($1, $2, 'not_started', 'done', '2026-03-10')`, [id(90), id(4)]);
        await home.sync(device);

        const result = await saveTaskSeries(SERIES, details({ name: 'Reading list' }), [task(2, 'Read it'), task(1, 'Chapter one')], { recordHistory: true });
        expect(result).toMatchObject({ created: false, structureChanged: true, metadataChanged: true, historyRecorded: true });
        const [upload] = await device.takeUploads();
        expect(upload.operations.filter((operation: { table: string }) => operation.table === 'tasks')).toEqual([
            { op: 'PATCH', table: 'tasks', id: id(2), data: expect.objectContaining({ sort_order: 0, indentation_level: 0, parent_task_id: null }) },
            { op: 'PATCH', table: 'tasks', id: id(1), data: expect.objectContaining({ sort_order: 1 }) },
            { op: 'DELETE', table: 'tasks', id: id(4), data: null },
        ]);
        expect(upload.operations.some((operation: { table: string; op: string }) => operation.table === 'task_updates' && operation.op === 'DELETE')).toBe(true);
    });

    it('is a parent’s to make', async () => {
        await home.deviceFor(eli);
        await expect(saveTaskSeries(SERIES, details(), [task(1, 'Mine')], { recordHistory: false })).rejects.toMatchObject({ name: 'WriteRefusedError' });
    });
});

describe('a task’s card', () => {
    it('saves its notes, time, weight and early completion, and its files and response fields', async () => {
        const device = await home.deviceFor(parent, { now: NOW });
        await saveTaskSeries(SERIES, details(), [task(1, 'Chapter one')], { recordHistory: false });
        await updateTaskDetails(id(1), { notes: 'Pages 1 to 10', specificTime: '16:30', weight: 2, overrideWorkAhead: true });
        await addTaskAttachment(id(1), { id: id(50), name: 'map.png', type: 'image/png', url: 'task-attachment/map.png' });
        const fieldId = await addResponseField(id(1), { type: 'rich_text', label: ' Summary ', description: null, weight: 1, required: true });
        await addResponseField(id(1), { type: 'photo', label: 'Picture', description: null, weight: 0, required: false });
        expect(await home.sync(device)).toEqual([{ ok: true }, { ok: true }, { ok: true }, { ok: true }, { ok: true }]);
        expect(await onServer(`SELECT notes, specific_time, weight, override_work_ahead FROM tasks`)).toEqual([{ notes: 'Pages 1 to 10', specific_time: '16:30:00', weight: 2, override_work_ahead: true }]);
        expect(await onServer(`SELECT label, required, sort_order FROM task_response_fields ORDER BY sort_order`)).toEqual([
            { label: 'Summary', required: true, sort_order: 0 },
            { label: 'Picture', required: false, sort_order: 1 },
        ]);

        await removeTaskAttachment(id(50));
        await removeResponseField(fieldId);
        expect(await home.sync(device)).toEqual([{ ok: true }, { ok: true }]);
        expect(await onServer(`SELECT count(*)::int AS n FROM task_attachments`)).toEqual([{ n: 0 }]);
        expect(await onServer(`SELECT label FROM task_response_fields`)).toEqual([{ label: 'Picture' }]);
    });
});

describe('a series’ schedule', () => {
    it('brings a sitting forward and takes it back, and catches its planned end up', async () => {
        const device = await home.deviceFor(parent, { now: NOW });
        await saveTaskSeries(SERIES, details({ workAheadAllowed: true }), [task(1, 'One'), pause(2), task(3, 'Two')], { recordHistory: false });
        await pullSeriesForward(SERIES, { day: '2026-03-11', place: 1 }, DISHES);
        await pullSeriesForward(SERIES, { day: '2026-03-11', place: 2 }, DISHES);
        await undoSeriesPullForward(SERIES);
        await catchUpSeriesSchedule(SERIES, { newPlannedEndDate: '2026-03-20', currentDayBreakCount: 2, choreId: DISHES });
        expect(await home.sync(device)).toEqual([{ ok: true }, { ok: true }, { ok: true }, { ok: true }, { ok: true }]);
        expect(await onServer(`SELECT pull_forward_count, pulled_forward_on, planned_end_date, baseline_day_break_count FROM task_series`)).toEqual([{ pull_forward_count: 1, pulled_forward_on: '2026-03-10', planned_end_date: '2026-03-20', baseline_day_break_count: 2 }]);
        expect((await onServer(`SELECT action_type FROM history_events ORDER BY occurred_at, action_type`)).map((row) => row.action_type)).toEqual([
            'task_series_catch_up',
            'task_series_pull_forward',
            'task_series_pull_forward',
        ]);
    });
});

describe('the series manager', () => {
    it('copies a series as a new draft, with its tasks back to not started, their headings, responses and files', async () => {
        const device = await home.deviceFor(parent, { now: NOW });
        await saveTaskSeries(SERIES, details({ workAheadAllowed: true }), [task(1, 'Chapter one'), task(2, 'Read it', 1), pause(3), task(4, 'Chapter two')], { recordHistory: false });
        await updateTaskDetails(id(2), { notes: 'Aloud', weight: 2 });
        await addResponseField(id(2), { type: 'rich_text', label: 'What happened?', description: null, weight: 1, required: true });
        await addTaskAttachment(id(4), { id: id(51), name: 'map.png', type: 'image/png', url: 'task-attachment/map.png' });
        expect((await home.sync(device)).every((outcome) => outcome.ok)).toBe(true);
        await server.sql.query(`UPDATE tasks SET workflow_state = 'done', completed_on = '2026-03-10' WHERE id = $1`, [id(2)]);
        await home.sync(device);

        const copyId = await duplicateTaskSeries(SERIES);
        expect((await home.sync(device)).every((outcome) => outcome.ok)).toBe(true);

        expect(await onServer(`SELECT name, family_member_id, chore_id, work_ahead_allowed, pull_forward_count FROM task_series WHERE id = $1`, [copyId])).toEqual([
            { name: 'Reading (copy)', family_member_id: null, chore_id: null, work_ahead_allowed: true, pull_forward_count: 0 },
        ]);
        const copied = await onServer(
            `SELECT t.id, t.title, t.sort_order, t.indentation_level, t.is_day_break, t.notes, t.weight, t.workflow_state, t.completed_on, t.child_tasks_complete,
                    (SELECT title FROM tasks p WHERE p.id = t.parent_task_id) AS heading
             FROM tasks t WHERE t.task_series_id = $1 ORDER BY t.sort_order`,
            [copyId]
        );
        expect(copied.map(({ id: _id, ...rest }) => rest)).toEqual([
            { title: 'Chapter one', sort_order: 0, indentation_level: 0, is_day_break: false, notes: null, weight: null, workflow_state: 'not_started', completed_on: null, child_tasks_complete: false, heading: null },
            { title: 'Read it', sort_order: 1, indentation_level: 1, is_day_break: false, notes: 'Aloud', weight: 2, workflow_state: 'not_started', completed_on: null, child_tasks_complete: true, heading: 'Chapter one' },
            { title: '', sort_order: 2, indentation_level: 0, is_day_break: true, notes: null, weight: null, workflow_state: 'not_started', completed_on: null, child_tasks_complete: true, heading: null },
            { title: 'Chapter two', sort_order: 3, indentation_level: 0, is_day_break: false, notes: null, weight: null, workflow_state: 'not_started', completed_on: null, child_tasks_complete: true, heading: null },
        ]);
        expect(copied.every((row) => ![id(1), id(2), id(3), id(4)].includes(row.id))).toBe(true);
        expect(await onServer(`SELECT f.label, f.required FROM task_response_fields f JOIN tasks t ON t.id = f.task_id WHERE t.task_series_id = $1`, [copyId])).toEqual([{ label: 'What happened?', required: true }]);
        expect(await onServer(`SELECT a.name, a.url FROM task_attachments a JOIN tasks t ON t.id = a.task_id WHERE t.task_series_id = $1`, [copyId])).toEqual([{ name: 'map.png', url: 'task-attachment/map.png' }]);
        // The original is as it was.
        expect(await onServer(`SELECT count(*)::int AS tasks FROM tasks WHERE task_series_id = $1`, [SERIES])).toEqual([{ tasks: 4 }]);
    });

    it('removes series with their tasks and everything on them, and leaves the rest', async () => {
        const device = await home.deviceFor(parent, { now: NOW });
        const OTHER = id(71);
        await saveTaskSeries(SERIES, details(), [task(1, 'Chapter one'), task(2, 'Read it', 1)], { recordHistory: false });
        await addResponseField(id(2), { type: 'rich_text', label: 'What happened?', description: null, weight: 1, required: true });
        await saveTaskSeries(OTHER, details({ name: 'Maths' }), [task(5, 'Sums')], { recordHistory: false });
        await home.sync(device);

        await removeTaskSeries([SERIES]);
        expect((await home.sync(device)).every((outcome) => outcome.ok)).toBe(true);
        expect(await onServer(`SELECT name FROM task_series`)).toEqual([{ name: 'Maths' }]);
        expect(await onServer(`SELECT title FROM tasks`)).toEqual([{ title: 'Sums' }]);
        expect(await onServer(`SELECT count(*)::int AS fields FROM task_response_fields`)).toEqual([{ fields: 0 }]);
    });

    it('is a parent’s to copy or remove', async () => {
        const grownUp = await home.deviceFor(parent, { now: NOW });
        await saveTaskSeries(SERIES, details(), [task(1, 'Chapter one')], { recordHistory: false });
        await home.sync(grownUp);
        await home.deviceFor(eli);
        await expect(duplicateTaskSeries(SERIES)).rejects.toMatchObject({ name: 'WriteRefusedError' });
        await expect(removeTaskSeries([SERIES])).rejects.toMatchObject({ name: 'WriteRefusedError' });
    });
});
