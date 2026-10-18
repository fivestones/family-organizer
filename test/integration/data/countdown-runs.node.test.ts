import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_COUNTDOWN_SETTINGS, getDefaultScheduleSettings } from '@family-organizer/shared-core';
import {
    buildRunnerQueue,
    countdownChoresOn,
    countdownRunId,
    finishCountdownStep,
    runAdvanceChange,
    runExtendChange,
    runStartChange,
    runStopChange,
    runTouchChange,
    saveCountdownRun,
    type Principal,
} from '@family-organizer/data';
import { WriteRefusedError } from '@family-organizer/data/powersync/mutate';
import { readCountdownDay, toCountdownDay, type CountdownDay } from '@family-organizer/data/chores/runs';
import { household, type Household } from '@/test/utils/data-area';
import type { TestDevice } from '@/test/utils/device';
import { DANA, DISHES, ELI, FAY, LAUNDRY, seedFamily } from '@/test/utils/family-fixture';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';

// A person's countdown run on a day, read beside the day's chores, and changed as it starts, moves on, gets more
// time and stops, through the real upload route into a real Postgres.

const parent: Principal = { type: 'parent', familyMemberId: DANA };
const eli: Principal = { type: 'kid', familyMemberId: ELI };
const DAY = '2026-03-09';
const DATE = new Date(`${DAY}T00:00:00Z`);
const SETTINGS = { ...DEFAULT_COUNTDOWN_SETTINGS, stackBufferSecs: 0 };
const NOW = new Date(`${DAY}T10:00:00.000Z`).getTime();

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
const readDay = async (device: TestDevice, day = DAY): Promise<CountdownDay> => toCountdownDay(day, await readCountdownDay(device.device.db, day));

/** Someone's queue for the day, worked out from what the device holds, as the countdown page does. */
async function queueOf(device: TestDevice, personId: string) {
    const day = await readDay(device);
    return buildRunnerQueue(
        {
            chores: countdownChoresOn(day.chores, day.completions, DATE, new Date(NOW)),
            markers: day.markers,
            allChores: day.chores,
            completions: day.completions,
            countdownSettings: SETTINGS,
            schedule: getDefaultScheduleSettings(),
            now: new Date(NOW),
            date: DATE,
        },
        { personId }
    );
}

describe('a countdown run', () => {
    it('is started by a kid for themselves, under the one id their run on that day has', async () => {
        const device = await home.deviceFor(eli, { now: `${DAY}T10:00:00.000Z` });
        const [first] = await queueOf(device, ELI);
        expect(first?.choreId).toBe(DISHES);

        expect(await saveCountdownRun(ELI, DAY, runStartChange(first!, NOW))).toBe(countdownRunId(ELI, DAY));
        expect(await home.sync(device)).toEqual([{ ok: true }]);
        expect(await onServer(`SELECT id, family_member_id, day::text, status, current_chore_id, skipped_chore_ids, step_extension_secs FROM countdown_runs`)).toEqual([
            { id: countdownRunId(ELI, DAY), family_member_id: ELI, day: DAY, status: 'running', current_chore_id: DISHES, skipped_chore_ids: [], step_extension_secs: 0 },
        ]);

        const [run] = (await readDay(device)).runs;
        expect(run).toMatchObject({ familyMemberId: ELI, day: DAY, status: 'running', currentChoreId: DISHES, skippedChoreIds: [], stepExtensionSecs: 0 });
    });

    it('gets more time, is touched, and stops, each change sent as it is made', async () => {
        const device = await home.deviceFor(eli);
        const queue = await queueOf(device, ELI);
        await saveCountdownRun(ELI, DAY, runStartChange(queue[0]!, NOW));
        const [run] = (await readDay(device)).runs;
        await saveCountdownRun(ELI, DAY, runExtendChange(run!, queue[0]!, SETTINGS, NOW + 60_000));
        await saveCountdownRun(ELI, DAY, runTouchChange(NOW + 120_000));
        await saveCountdownRun(ELI, DAY, runStopChange('user', NOW + 180_000));

        expect(await home.sync(device)).toEqual([{ ok: true }, { ok: true }, { ok: true }, { ok: true }]);
        expect(await onServer(`SELECT status, stopped_reason, step_extension_secs, step_extension_count, current_chore_id FROM countdown_runs`)).toEqual([
            { status: 'stopped', stopped_reason: 'user', step_extension_secs: SETTINGS.stepExtensionSecs, step_extension_count: 1, current_chore_id: DISHES },
        ]);
    });

    it('marks the live step done and moves on in one change, which reaches the server as one', async () => {
        const device = await home.deviceFor(eli, { now: `${DAY}T10:05:00.000Z` });
        const queue = await queueOf(device, ELI);
        await saveCountdownRun(ELI, DAY, runStartChange(queue[0]!, NOW));
        const [run] = (await readDay(device)).runs;

        const result = await finishCountdownStep({
            memberId: ELI,
            day: DAY,
            choreId: DISHES,
            advance: (completed) => runAdvanceChange(run!, queue, NOW + 300_000, { settledChoreIds: [DISHES], startDelaySecs: completed ? 30 : 0 }),
        });
        expect(result).toMatchObject({ status: 'completed' });

        expect(await home.sync(device)).toEqual([{ ok: true }, { ok: true }]);
        expect(await onServer(`SELECT completed_by, marked_by FROM chore_completions WHERE chore_id = $1`, [DISHES])).toEqual([{ completed_by: ELI, marked_by: null }]);
        expect(await onServer(`SELECT current_chore_id, step_started_at FROM countdown_runs`)).toEqual([
            { current_chore_id: LAUNDRY, step_started_at: new Date(NOW + 330_000).toISOString() },
        ]);
        expect(await onServer(`SELECT action_type FROM history_events`)).toEqual([{ action_type: 'chore_marked_done' }]);
    });

    it('moves on without marking a chore up for grabs that someone else already did', async () => {
        const fayDevice = await home.deviceFor({ type: 'kid', familyMemberId: FAY }, { now: `${DAY}T09:00:00.000Z` });
        await finishCountdownStep({ memberId: FAY, day: DAY, choreId: LAUNDRY, advance: () => ({}) });
        expect(await home.sync(fayDevice)).toEqual([{ ok: true }]);

        const device = await home.deviceFor(eli, { now: `${DAY}T10:00:00.000Z` });
        const queue = await queueOf(device, ELI);
        // Laundry is off Eli's plate: Fay claimed it.
        expect(queue.map((step) => step.choreId)).toEqual([DISHES]);
    });

    it('is a parent’s to start, change or stop for anyone, and a kid’s only for themselves', async () => {
        const kid = await home.deviceFor(eli);
        const queue = await queueOf(kid, FAY);
        await expect(saveCountdownRun(FAY, DAY, runStartChange(queue[0]!, NOW))).rejects.toBeInstanceOf(WriteRefusedError);

        const grownUp = await home.deviceFor(parent);
        await saveCountdownRun(FAY, DAY, runStartChange(queue[0]!, NOW));
        await saveCountdownRun(FAY, DAY, runStopChange('user', NOW + 60_000));
        expect(await home.sync(grownUp)).toEqual([{ ok: true }, { ok: true }]);
        expect(await onServer(`SELECT family_member_id, status FROM countdown_runs`)).toEqual([{ family_member_id: FAY, status: 'stopped' }]);
    });

    it('is one row when two devices start it before either has heard of the other', async () => {
        const tablet = await home.deviceFor(eli);
        const queue = await queueOf(tablet, ELI);
        await saveCountdownRun(ELI, DAY, runStartChange(queue[0]!, NOW));
        const phone = await home.deviceFor(eli);
        await saveCountdownRun(ELI, DAY, runStartChange(queue[1]!, NOW + 10_000));

        home.use(tablet);
        expect(await home.sync(tablet)).toEqual([{ ok: true }]);
        expect(await home.sync(phone)).toEqual([{ ok: true }]);
        expect(await onServer(`SELECT id, current_chore_id FROM countdown_runs`)).toEqual([{ id: countdownRunId(ELI, DAY), current_chore_id: LAUNDRY }]);
    });

    it('is not made by a change that does not start it', async () => {
        const device = await home.deviceFor(eli);
        expect(await saveCountdownRun(ELI, DAY, runTouchChange(NOW))).toBeNull();
        expect(await home.sync(device)).toEqual([]);
        await expect(saveCountdownRun(ELI, 'today', runTouchChange(NOW))).rejects.toThrow('YYYY-MM-DD');
    });

    it('is read with the day, along with a run a device left running on an earlier day', async () => {
        await server.sql.query(
            `INSERT INTO countdown_runs (id, family_member_id, day, status, current_chore_id, started_at) VALUES
                ($1, $2, '2026-03-08', 'running', $4, '2026-03-08T10:00:00Z'),
                ($3, $5, '2026-03-07', 'stopped', $4, '2026-03-07T10:00:00Z')`,
            [countdownRunId(ELI, '2026-03-08'), ELI, countdownRunId(FAY, '2026-03-07'), DISHES, FAY]
        );
        const device = await home.deviceFor(parent);
        const runs = (await readDay(device)).runs;
        expect(runs.map((run) => [run.familyMemberId, run.day, run.status])).toEqual([[ELI, '2026-03-08', 'running']]);
    });
});
