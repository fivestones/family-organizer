import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addChore, assigneesOn, changeChoreSchedule, choreOn, dayToDate, removeChore, removeFamilyMember, reorderChores, setChoresTiming, termsOn, updateChore, type Principal } from '@family-organizer/data';
import { readChore, readChores, toChores } from '@family-organizer/data/powersync/chores';
import { household, type Household } from '@/test/utils/data-area';
import type { TestDevice } from '@/test/utils/device';
import { DANA, DISHES, ELI, FAY, LAUNDRY, seedFamily } from '@/test/utils/family-fixture';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';

// The family's chores, made and changed on a device and carried to the server by the real upload route.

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
const versionsOf = (choreId: string) => onServer(`SELECT * FROM chore_versions WHERE chore_id = $1 ORDER BY effective_from`, [choreId]);

describe('a chore', () => {
    it('is added after the others, with who it is for and when in the day it is due', async () => {
        const device = await home.deviceFor(parent);

        const id = await addChore({
            title: '  Feed the cat ',
            startDate: '2026-03-09',
            rrule: 'RRULE:FREQ=DAILY',
            isUpForGrabs: true,
            rewardType: 'fixed',
            rewardAmount: 0.5,
            rewardCurrency: 'USD',
            timing: { mode: 'before_marker', markerKey: 'breakfast', event: 'started', fallbackTime: '07:30' },
            assigneeIds: [FAY, ELI, FAY],
        });

        const read = choreOn(toChores(await readChores(device.device.db)).find((chore) => chore.id === id)!, '2026-03-09');
        expect(read).toMatchObject({ title: 'Feed the cat', rrule: 'FREQ=DAILY', isUpForGrabs: true, rewardAmount: 0.5, sortOrder: 1, assigneeIds: [FAY, ELI], timing: { mode: 'before_marker', markerKey: 'breakfast', event: 'started', fallbackTime: '07:30' } });
        expect(await home.sync(device)).toEqual([{ ok: true }]);
        expect(await onServer(`SELECT title, timing_mode, timing_marker_key, timing_event, timing_fallback_time, sort_order FROM chores WHERE id = $1`, [id])).toEqual([
            { title: 'Feed the cat', timing_mode: 'before_marker', timing_marker_key: 'breakfast', timing_event: 'started', timing_fallback_time: '07:30:00', sort_order: 1 },
        ]);
        expect(await versionsOf(id)).toMatchObject([
            { effective_from: '2026-03-09', start_date: '2026-03-09', rrule: 'FREQ=DAILY', is_ended: false, assignee_ids: [FAY, ELI], is_up_for_grabs: true, reward_type: 'fixed', reward_amount: 0.5, reward_currency: 'USD', changed_by: DANA },
        ]);
    });

    it('is changed by sending only what changed, and a new timing clears what the old one used', async () => {
        const device = await home.deviceFor(parent);
        await updateChore(DISHES, { timing: { mode: 'between_times', startTime: '17:00', endTime: '19:00' }, title: 'Dishes' });
        await home.sync(device);
        await updateChore(DISHES, { title: 'Evening dishes', timing: { mode: 'named_window', windowKey: 'evening' }, assigneeIds: [FAY, DANA] }, '2026-03-09');

        const [upload] = await device.takeUploads();
        expect(upload.operations).toEqual([
            { op: 'PATCH', table: 'chores', id: DISHES, data: { title: 'Evening dishes', timing_mode: 'named_window', timing_window_key: 'evening', timing_start_time: null, timing_end_time: null } },
            { op: 'PUT', table: 'chore_versions', id: `${DISHES}.2026-03-09`, data: expect.objectContaining({ chore_id: DISHES, effective_from: '2026-03-09', assignee_ids: JSON.stringify([FAY, DANA]), changed_by: DANA }) },
        ]);
        await expect(updateChore('00000000-0000-4000-8000-000000000999', { title: 'Nothing' })).rejects.toThrow('no longer exists');
        await expect(updateChore(DISHES, { title: '  ' })).rejects.toThrow('needs a title');
    });

    it('takes a window\'s chores to any time at once, is reordered, and is removed with its versions', async () => {
        const device = await home.deviceFor(parent);
        await updateChore(DISHES, { timing: { mode: 'named_window', windowKey: 'evening' } });
        await updateChore(LAUNDRY, { timing: { mode: 'named_window', windowKey: 'evening' } });

        await setChoresTiming([DISHES, LAUNDRY], { mode: 'anytime' });
        await reorderChores([LAUNDRY, DISHES]);
        await removeChore(DISHES);

        expect(await home.sync(device)).toEqual([{ ok: true }, { ok: true }, { ok: true }, { ok: true }, { ok: true }]);
        expect(await onServer(`SELECT title, timing_mode, timing_window_key, sort_order FROM chores ORDER BY sort_order`)).toEqual([{ title: 'Laundry', timing_mode: 'anytime', timing_window_key: null, sort_order: 0 }]);
        expect(await versionsOf(DISHES)).toEqual([]);
    });

    it('is a parent\'s to make, change and remove', async () => {
        const device = await home.deviceFor(eli);
        await expect(addChore({ title: 'Nap', startDate: '2026-03-09' })).rejects.toMatchObject({ reason: 'not_allowed' });
        await expect(updateChore(DISHES, { title: 'Nothing' })).rejects.toMatchObject({ reason: 'not_allowed' });
        await expect(removeChore(DISHES)).rejects.toMatchObject({ reason: 'not_allowed' });
        expect(await device.takeUploads()).toEqual([]);
    });
});

describe('a change from a day', () => {
    const chore = async (device: TestDevice, choreId = DISHES) => (await readChore(device.device.db, choreId))!;
    const people = async (device: TestDevice, day: string) => termsOn(await chore(device), day).assigneeIds;

    it('holds from that day and leaves the days before as they were, with who made it and when', async () => {
        const device = await home.deviceFor(parent);
        await updateChore(DISHES, { weight: 3 }, '2026-04-01');
        const read = await chore(device);
        expect([termsOn(read, '2026-03-31').weight, termsOn(read, '2026-04-01').weight, termsOn(read, '2027-01-01').weight]).toEqual([null, 3, 3]);
        expect(await home.sync(device)).toEqual([{ ok: true }]);
        const [first, second] = await versionsOf(DISHES);
        expect(first).toMatchObject({ effective_from: '2026-01-01', rrule: 'FREQ=DAILY', assignee_ids: [ELI, FAY], weight: null });
        // Only what changed is stored: everything else is as the version before says.
        expect(second).toMatchObject({ effective_from: '2026-04-01', start_date: null, rrule: null, assignee_ids: null, weight: 3, reward_type: 'weight', changed_by: DANA });
        await expect(updateChore(DISHES, { weight: 4 })).rejects.toThrow('Choose the day');
    });

    it('is kept from both of two devices that changed different things about the same day, one of them offline', async () => {
        const tablet = await home.deviceFor(parent, { now: '2026-03-20T09:00:00.000Z' });
        const phone = await home.deviceFor(parent, { now: '2026-03-20T10:00:00.000Z' });
        home.use(tablet);
        await updateChore(DISHES, { assigneeIds: [FAY] }, '2026-04-01');
        home.use(phone);
        await updateChore(DISHES, { weight: 5 }, '2026-04-01');
        // The phone's was saved first and arrives last.
        expect(await home.sync(tablet)).toEqual([{ ok: true }]);
        expect(await home.sync(phone)).toEqual([{ ok: true }]);
        await home.sync(tablet);
        for (const device of [tablet, phone]) {
            expect(termsOn(await chore(device), '2026-04-01')).toMatchObject({ assigneeIds: [FAY], weight: 5, rrule: 'FREQ=DAILY' });
            expect(termsOn(await chore(device), '2026-03-31')).toMatchObject({ assigneeIds: [ELI, FAY], weight: null });
        }
    });

    it('takes the later list of people whole when two devices changed it from the same day', async () => {
        const tablet = await home.deviceFor(parent);
        const phone = await home.deviceFor(parent);
        home.use(tablet);
        await updateChore(DISHES, { assigneeIds: [FAY] }, '2026-04-01');
        home.use(phone);
        await updateChore(DISHES, { assigneeIds: [DANA, ELI] }, '2026-04-01');
        await home.sync(tablet);
        await home.sync(phone);
        await home.sync(tablet);
        expect(await people(tablet, '2026-04-02')).toEqual([DANA, ELI]);
        expect(await people(tablet, '2026-03-30')).toEqual([ELI, FAY]);
    });

    it('lets each of two devices change the same chore from a different day, the earlier carrying through what the later left alone', async () => {
        const tablet = await home.deviceFor(parent);
        const phone = await home.deviceFor(parent);
        home.use(tablet);
        await updateChore(DISHES, { weight: 5 }, '2026-05-01');
        home.use(phone);
        await updateChore(DISHES, { assigneeIds: [FAY], weight: 2 }, '2026-04-01');
        await home.sync(tablet);
        await home.sync(phone);
        const read = await chore(phone);
        expect(termsOn(read, '2026-04-15')).toMatchObject({ assigneeIds: [FAY], weight: 2 });
        expect(termsOn(read, '2026-05-15')).toMatchObject({ assigneeIds: [FAY], weight: 5 });
    });

    it('stops a job after its last day, and starts it again, in versions', async () => {
        const device = await home.deviceFor(parent);
        await changeChoreSchedule(DISHES, { kind: 'end', lastDay: '2026-03-20' }, '2026-03-09');
        expect(assigneesOn(await chore(device), dayToDate('2026-03-20'))).toEqual([ELI, FAY]);
        expect(assigneesOn(await chore(device), dayToDate('2026-03-21'))).toEqual([]);
        await changeChoreSchedule(DISHES, { kind: 'restart', on: '2026-04-06' }, '2026-03-25');
        expect(await home.sync(device)).toEqual([{ ok: true }, { ok: true }]);
        const read = await chore(device);
        expect(['2026-03-20', '2026-03-21', '2026-04-05', '2026-04-06'].map((day) => assigneesOn(read, dayToDate(day)).length)).toEqual([2, 0, 0, 2]);
    });

    it('drops someone who has left the family from what an offline device sends later', async () => {
        const tablet = await home.deviceFor(parent);
        const phone = await home.deviceFor(parent);
        home.use(phone);
        await updateChore(DISHES, { assigneeIds: [FAY, ELI, DANA] }, '2026-04-01');
        home.use(tablet);
        await removeFamilyMember(ELI);
        await home.sync(tablet);
        expect(await home.sync(phone)).toEqual([{ ok: true }]);
        expect((await versionsOf(DISHES)).map((version) => version.assignee_ids)).toEqual([[FAY], [FAY, DANA]]);
    });
});
