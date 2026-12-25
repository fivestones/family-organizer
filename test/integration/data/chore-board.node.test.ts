import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearRoutineMarker, markRoutineMarker, readChoreRemovalImpact, setChoreSortOrders, toggleChoreNotDone, type Principal } from '@family-organizer/data';
import { readChoreBoard, toChoreBoard } from '@family-organizer/data/chores/board';
import { readChoreCompletionsBetween } from '@family-organizer/data/chores/completions';
import { household, type Household } from '@/test/utils/data-area';
import { DANA, DISHES, ELI, FAY, LAUNDRY, seedFamily } from '@/test/utils/family-fixture';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';

// The chore board a day is drawn from, and what it changes besides checking off: marking a chore not done, the
// household's moments, and the family's order of chores.

const parent: Principal = { type: 'parent', familyMemberId: DANA };
const eli: Principal = { type: 'kid', familyMemberId: ELI };
const fay: Principal = { type: 'kid', familyMemberId: FAY };
const DAY = '2026-03-09';
const MORNING = '00000000-0000-4000-8000-000000000050';

let server: TestDatabase;
let home: Household;
beforeEach(async () => {
    server = await createTestDatabase();
    await seedFamily(server);
    await server.sql.query(`INSERT INTO routines (id, name, sort_order) VALUES ($1, 'Morning', 0)`, [MORNING]);
    await server.sql.query(`INSERT INTO routine_steps (routine_id, chore_id, position) VALUES ($1, $2, 1), ($1, $3, 0)`, [MORNING, DISHES, LAUNDRY]);
    home = household(() => server);
});
afterEach(async () => {
    await home.close();
    await server.close();
});

const onServer = async <Row = Record<string, any>>(text: string, params: unknown[] = []) => (await server.sql.query<Row>(text, params as any[])).rows;

describe('the chore board', () => {
    it('holds every chore, the day’s completions and moments, and each routine with its chores in order', async () => {
        const device = await home.deviceFor(parent, { now: `${DAY}T07:00:00.000Z` });
        await markRoutineMarker(DAY, 'breakfast', 'started');
        await toggleChoreNotDone({ choreId: DISHES, memberId: ELI, day: DAY });

        const board = toChoreBoard(DAY, await readChoreBoard(device.device.db, DAY));

        expect(board.chores.map((chore) => chore.id)).toEqual([DISHES, LAUNDRY]);
        expect(board.completions).toMatchObject([{ choreId: DISHES, completedBy: ELI, markedBy: DANA, completedAt: null, notDone: true }]);
        expect(board.routines).toMatchObject([{ id: MORNING, name: 'Morning', onStepOverrun: 'wait', choreIds: [LAUNDRY, DISHES] }]);
        expect(board.markers).toEqual([{ day: DAY, markerKey: 'breakfast', startedAt: `${DAY}T07:00:00.000Z`, startedBy: DANA, completedAt: null, completedBy: null }]);
        // Another day's board has none of it.
        const tomorrow = toChoreBoard('2026-03-10', await readChoreBoard(device.device.db, '2026-03-10'));
        expect(tomorrow).toMatchObject({ completions: [], markers: [] });
    });

    it('gives the completions of a run of days, both ends included, for a view that looks back or ahead', async () => {
        await server.sql.query(
            `INSERT INTO chore_completions (id, chore_id, completed_by, date_due, completed_at) VALUES
                ('00000000-0000-4000-8000-000000000061', $1, $2, '2026-03-01', '2026-03-01T08:00:00Z'),
                ('00000000-0000-4000-8000-000000000062', $1, $2, '2026-03-02', NULL),
                ('00000000-0000-4000-8000-000000000063', $1, $2, '2026-03-04', '2026-03-04T08:00:00Z'),
                ('00000000-0000-4000-8000-000000000064', $1, $2, '2026-03-05', '2026-03-05T08:00:00Z')`,
            [DISHES, ELI]
        );
        const device = await home.deviceFor(parent);
        const rows = await readChoreCompletionsBetween(device.device.db, '2026-03-02', '2026-03-04');
        expect(rows.map((row) => row.date_due)).toEqual(['2026-03-02', '2026-03-04']);
    });
});

describe('marking a chore not done', () => {
    it('marks it, then puts it back to waiting, with the history of each', async () => {
        const device = await home.deviceFor(parent);
        expect(await toggleChoreNotDone({ choreId: DISHES, memberId: ELI, day: DAY })).toMatchObject({ status: 'marked_not_done' });
        expect(await toggleChoreNotDone({ choreId: DISHES, memberId: ELI, day: DAY })).toMatchObject({ status: 'reverted' });

        expect(await home.sync(device)).toEqual([{ ok: true }, { ok: true }]);
        expect(await onServer(`SELECT completed_by, marked_by, completed_at, not_done FROM chore_completions`)).toEqual([{ completed_by: ELI, marked_by: DANA, completed_at: null, not_done: false }]);
        expect(await onServer(`SELECT action_type, summary, actor_id FROM history_events ORDER BY occurred_at, action_type`)).toEqual([
            { action_type: 'chore_marked_not_done', summary: 'Marked "Dishes" as not done', actor_id: DANA },
            { action_type: 'chore_marked_undone', summary: 'Reverted "Dishes" to pending', actor_id: DANA },
        ]);
    });

    it('is done by a kid for themselves or a brother or sister, who is named on it', async () => {
        const device = await home.deviceFor(fay);
        await toggleChoreNotDone({ choreId: DISHES, memberId: ELI, day: DAY });
        expect(await home.sync(device)).toEqual([{ ok: true }]);
        expect(await onServer(`SELECT completed_by, marked_by, not_done FROM chore_completions`)).toEqual([{ completed_by: ELI, marked_by: FAY, not_done: true }]);
    });

    it('turns the mark from an existing completion, checked off or not', async () => {
        const device = await home.deviceFor(eli);
        await home.sync(device);
        await toggleChoreNotDone({ choreId: DISHES, memberId: ELI, day: DAY });
        await expect(toggleChoreNotDone({ choreId: '00000000-0000-4000-8000-000000000999', memberId: ELI, day: DAY })).rejects.toThrow('no longer exists');
        await expect(toggleChoreNotDone({ choreId: DISHES, memberId: ELI, day: '9 March' })).rejects.toThrow('YYYY-MM-DD');
        expect(await home.sync(device)).toEqual([{ ok: true }]);
        expect(await onServer(`SELECT completed_by, marked_by, not_done FROM chore_completions`)).toEqual([{ completed_by: ELI, marked_by: null, not_done: true }]);
    });
});

describe('the household’s moments', () => {
    it('are marked started and finished by a parent, and cleared back to their usual time', async () => {
        const device = await home.deviceFor(parent, { now: `${DAY}T18:30:00.000Z` });
        await markRoutineMarker(DAY, 'dinner', 'started');
        device.setNow(`${DAY}T19:05:00.000Z`);
        await markRoutineMarker(DAY, 'dinner', 'finished');
        expect(await home.sync(device)).toEqual([{ ok: true }, { ok: true }]);
        expect(await onServer(`SELECT day, marker_key, started_at, started_by, completed_at, completed_by FROM routine_marker_statuses`)).toEqual([
            { day: DAY, marker_key: 'dinner', started_at: `${DAY}T18:30:00.000Z`, started_by: DANA, completed_at: `${DAY}T19:05:00.000Z`, completed_by: DANA },
        ]);

        await clearRoutineMarker(DAY, 'dinner');
        expect(await home.sync(device)).toEqual([{ ok: true }]);
        expect(await onServer(`SELECT started_at, completed_at FROM routine_marker_statuses`)).toEqual([{ started_at: null, completed_at: null }]);
    });

    it('are a parent’s to mark', async () => {
        await home.deviceFor(eli);
        await expect(markRoutineMarker(DAY, 'dinner', 'started')).rejects.toMatchObject({ name: 'WriteRefusedError' });
    });
});

describe('the family’s order of chores', () => {
    it('takes new places from the sequence view', async () => {
        const device = await home.deviceFor(parent);
        await setChoreSortOrders({ [LAUNDRY]: 0, [DISHES]: 1 });
        await expect(setChoreSortOrders({ [DISHES]: Number.NaN })).rejects.toThrow('number');
        expect(await home.sync(device)).toEqual([{ ok: true }]);
        expect(await onServer(`SELECT id, sort_order FROM chores ORDER BY sort_order`)).toEqual([
            { id: LAUNDRY, sort_order: 0 },
            { id: DISHES, sort_order: 1 },
        ]);
    });
});

describe('what removing a chore takes with it', () => {
    it('counts its completions and assignees, and names any task series it still schedules', async () => {
        await server.sql.query(`INSERT INTO chore_completions (id, chore_id, completed_by, date_due, completed_at) VALUES (gen_random_uuid(), $1, $2, $3, now())`, [DISHES, ELI, DAY]);
        await server.sql.query(`INSERT INTO task_series (id, name, chore_id) VALUES (gen_random_uuid(), 'Reading', $1)`, [DISHES]);
        await home.deviceFor(parent);

        expect(await readChoreRemovalImpact(DISHES)).toMatchObject({ choreId: DISHES, title: 'Dishes', completionCount: 1, assigneeCount: 2, taskSeries: [{ name: 'Reading' }] });
        expect(await readChoreRemovalImpact(LAUNDRY)).toMatchObject({ completionCount: 0, assigneeCount: 2, taskSeries: [] });
        expect(await readChoreRemovalImpact('00000000-0000-4000-8000-000000000999')).toBeNull();
    });
});
