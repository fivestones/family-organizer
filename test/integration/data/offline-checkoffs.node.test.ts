import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Principal } from '@family-organizer/data';
import { completeJointChore, toggleChoreNotDone } from '@family-organizer/data';
import { bindDevice } from '@family-organizer/data/powersync';
import { createPowerSyncChoresBackend } from '@family-organizer/data/powersync/chores';
import { ChangeTooLargeError, mutate } from '@family-organizer/data/powersync/mutate';
import { createSession } from '@/lib/server/sessions';
import { applyUpload, type UploadOutcome } from '@/lib/server/upload';
import { openTestDevice, type TestDevice } from '@/test/utils/device';
import { DANA, DISHES, ELI, FAY, LAUNDRY, seedFamily } from '@/test/utils/family-fixture';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';

// Two devices that record the same person's chore for the same day without knowing of each other, and then send what
// they have, in either order. Each is a real local database; the server is the real upload code on a real Postgres.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const DAY = '2026-03-09';
const TEN = '2026-03-09T10:00:00.000Z';
const ELEVEN = '2026-03-09T11:00:00.000Z';
const NOON = '2026-03-09T12:00:00.000Z';
const dana: Principal = { type: 'parent', familyMemberId: DANA };
const eli: Principal = { type: 'kid', familyMemberId: ELI };
const fay: Principal = { type: 'kid', familyMemberId: FAY };

let server: TestDatabase;
const devices: TestDevice[] = [];
beforeEach(async () => {
    server = await createTestDatabase();
    await seedFamily(server);
});
afterEach(async () => {
    await Promise.all(devices.splice(0).map((device) => device.close()));
    await server.close();
});

const onServer = async <Row = Record<string, any>>(text: string) => (await server.sql.query<Row>(text)).rows;
const record = () => onServer(`SELECT completed_by, marked_by, completed_at, not_done, allowance_awarded FROM chore_completions ORDER BY completed_by`);

/** A device with no network that holds the family, its chores, and whatever completions the server had when it left. */
async function away(principal: Principal, now: string): Promise<TestDevice> {
    const device = await openTestDevice(principal, { now });
    devices.push(device);
    await device.receive('family_members', [{ id: DANA, name: 'Dana', role: 'parent', sort_order: 0 }, { id: ELI, name: 'Eli', role: 'child', sort_order: 1 }, { id: FAY, name: 'Fay', role: 'child', sort_order: 2 }]);
    await device.receive('chores', [{ id: DISHES, title: 'Dishes', timing_mode: 'anytime' }, { id: LAUNDRY, title: 'Laundry', timing_mode: 'anytime' }]);
    const version = (choreId: string, rest: Record<string, unknown>) => ({ id: `${choreId}.2026-01-01`, chore_id: choreId, effective_from: '2026-01-01', start_date: '2026-01-01', rrule: 'FREQ=DAILY', is_ended: 0, assignee_ids: JSON.stringify([ELI, FAY]), rotation_type: 'none', reward_type: 'weight', ...rest });
    await device.receive('chore_versions', [version(DISHES, { is_up_for_grabs: 0, is_joint: 1 }), version(LAUNDRY, { is_up_for_grabs: 1, is_joint: 0 })]);
    await catchUp(device);
    return device;
}
/** What sync does once a device is back: it holds what the server holds. */
async function catchUp(device: TestDevice) {
    await device.device.db.execute(`DELETE FROM chore_completions`);
    const rows = await onServer(`SELECT * FROM chore_completions`);
    await device.receive('chore_completions', rows.map((row) => ({ ...row, not_done: row.not_done ? 1 : 0, allowance_awarded: row.allowance_awarded ? 1 : 0 })));
}
/** Sends what a device has waiting, as its person, and returns what the server made of each. */
async function send(device: TestDevice) {
    const { session } = await createSession(server.db, device.device.principal);
    const outcomes: UploadOutcome[] = [];
    for (const body of await device.takeUploads()) outcomes.push((await applyUpload(server.db, session, body)).outcome);
    return outcomes.map((outcome) => (outcome.ok ? 'ok' : outcome.reason));
}
const check = (device: TestDevice, memberId = ELI, choreId = DISHES) => createPowerSyncChoresBackend(device.device).completeChore({ choreId, memberId, day: DAY, markedBy: device.device.principal.familyMemberId === memberId ? null : device.device.principal.familyMemberId });
const uncheck = (device: TestDevice, memberId = ELI, undo?: { id: string; at: string }) => createPowerSyncChoresBackend(device.device).reopenChore({ choreId: DISHES, memberId, day: DAY, undo, markedBy: device.device.principal.familyMemberId === memberId ? null : device.device.principal.familyMemberId });
const notDone = async (device: TestDevice, memberId = ELI) => {
    bindDevice(device.device);
    return toggleChoreNotDone({ choreId: DISHES, memberId, day: DAY });
};
const DONE_AT = (at: string, marked_by: string | null = null) => [{ completed_by: ELI, marked_by, completed_at: at, not_done: false, allowance_awarded: false }];
const NOT_DONE = [{ completed_by: ELI, marked_by: DANA, completed_at: null, not_done: true, allowance_awarded: false }];

describe('one chore checked off on two devices with no network', () => {
    it('is done once, with the time and name that arrived first, in either order', async () => {
        for (const [first, second, expected] of [['eli', 'dana', DONE_AT(TEN)], ['dana', 'eli', DONE_AT(ELEVEN, DANA)]] as const) {
            await onServer(`DELETE FROM chore_completions`);
            const both = { eli: await away(eli, TEN), dana: await away(dana, ELEVEN) };
            const [one, two] = [await check(both.eli), await check(both.dana)];
            // Both worked out the same id, so what either does next is about the same record.
            expect(one).toMatchObject({ status: 'completed' });
            expect((two as { completionId: string }).completionId).toBe((one as { completionId: string }).completionId);

            expect(await send(both[first])).toEqual(['ok']);
            expect(await send(both[second])).toEqual(['ok']);
            expect(await record()).toEqual(expected);
        }
        expect(await onServer(`SELECT 1 FROM write_refusals`)).toEqual([]);
    });

    it('is done once when it is a record both already had', async () => {
        await onServer(`INSERT INTO chore_completions (id, chore_id, completed_by, date_due) VALUES ('${id(41)}', '${DISHES}', '${ELI}', '${DAY}')`);
        const [kid, parent] = [await away(eli, TEN), await away(dana, ELEVEN)];
        await check(kid);
        await check(parent);
        expect(await send(kid)).toEqual(['ok']);
        expect(await send(parent)).toEqual(['ok']);
        expect(await record()).toEqual(DONE_AT(TEN));
    });

    it('is done when the server\'s record of it has an id no device works out, as one from InstantDB does', async () => {
        const kid = await away(eli, TEN);
        await check(kid);
        await onServer(`INSERT INTO chore_completions (id, chore_id, completed_by, date_due) VALUES ('${id(41)}', '${DISHES}', '${ELI}', '${DAY}')`);
        expect(await send(kid)).toEqual(['ok']);
        expect(await record()).toEqual(DONE_AT(TEN));
        expect(await onServer(`SELECT id FROM chore_completions`)).toEqual([{ id: id(41) }]);
    });

    it('gives each person of a joint chore their own, beside one of them who had checked it off already', async () => {
        const [kid, parent] = [await away(eli, TEN), await away(dana, ELEVEN)];
        await check(kid);
        bindDevice(parent.device);
        expect(await completeJointChore({ choreId: DISHES, memberIds: [ELI, FAY], day: DAY, recorder: DANA })).toEqual([ELI, FAY]);
        expect(await send(kid)).toEqual(['ok']);
        expect(await send(parent)).toEqual(['ok']);
        expect(await record()).toEqual([...DONE_AT(TEN), { completed_by: FAY, marked_by: DANA, completed_at: ELEVEN, not_done: false, allowance_awarded: false }]);
    });

    it('still goes to one person when it is up for grabs', async () => {
        const [one, two, parent] = [await away(eli, TEN), await away(fay, ELEVEN), await away(dana, NOON)];
        await check(one, ELI, LAUNDRY);
        await check(two, FAY, LAUNDRY);
        await check(parent, ELI, LAUNDRY);
        expect(await send(one)).toEqual(['ok']);
        expect(await send(two)).toEqual(['already_claimed']);
        // The parent recorded the same claim as Eli's own.
        expect(await send(parent)).toEqual(['ok']);
        expect(await record()).toEqual(DONE_AT(TEN));
    });
});

describe('a checkoff waiting on one device', () => {
    it('is done over a record that was checked and unchecked elsewhere', async () => {
        const [kid, parent] = [await away(eli, ELEVEN), await away(dana, TEN)];
        await check(kid);
        await check(parent);
        await uncheck(parent);
        expect(await send(parent)).toEqual(['ok', 'ok']);
        expect(await send(kid)).toEqual(['ok']);
        expect(await record()).toEqual(DONE_AT(ELEVEN));
    });

    it('does not beat a parent\'s "not done", in either order, and can be made again once it is known', async () => {
        for (const parentIsFirst of [true, false]) {
            await onServer(`DELETE FROM chore_completions`);
            await onServer(`DELETE FROM write_refusals`);
            const [kid, parent] = [await away(eli, TEN), await away(dana, ELEVEN)];
            await check(kid);
            await notDone(parent);
            if (parentIsFirst) {
                expect(await send(parent)).toEqual(['ok']);
                expect(await send(kid)).toEqual(['marked_not_done']);
                expect(await onServer(`SELECT family_member_id, mutation, reason FROM write_refusals`)).toEqual([{ family_member_id: ELI, mutation: 'completeChore', reason: 'marked_not_done' }]);
            } else {
                expect(await send(kid)).toEqual(['ok']);
                expect(await send(parent)).toEqual(['ok']);
            }
            expect(await record()).toEqual(NOT_DONE);

            await catchUp(kid);
            kid.setNow(NOON);
            await check(kid);
            expect(await send(kid)).toEqual(['ok']);
            expect(await record()).toEqual(DONE_AT(NOON));
        }
    });

    it('does not beat a parent\'s "not done" on a record both already had either', async () => {
        await onServer(`INSERT INTO chore_completions (id, chore_id, completed_by, date_due) VALUES ('${id(41)}', '${DISHES}', '${ELI}', '${DAY}')`);
        const [kid, parent] = [await away(eli, TEN), await away(dana, ELEVEN)];
        await check(kid);
        await notDone(parent);
        expect(await send(parent)).toEqual(['ok']);
        expect(await send(kid)).toEqual(['marked_not_done']);
        expect(await record()).toEqual(NOT_DONE);
    });

    it('beats a sister\'s "not done", in either order', async () => {
        for (const sisterIsFirst of [true, false]) {
            await onServer(`DELETE FROM chore_completions`);
            const [kid, sister] = [await away(eli, TEN), await away(fay, ELEVEN)];
            await check(kid);
            await notDone(sister);
            if (sisterIsFirst) {
                expect(await send(sister)).toEqual(['ok']);
                expect(await send(kid)).toEqual(['ok']);
            } else {
                expect(await send(kid)).toEqual(['ok']);
                expect(await send(sister)).toEqual(['conflict']);
            }
            expect(await record()).toEqual(DONE_AT(TEN));
        }
    });

    it('is done where it had been paid for and unchecked, and stays marked as paid', async () => {
        const kid = await away(eli, TEN);
        await check(kid);
        await onServer(`INSERT INTO chore_completions (id, chore_id, completed_by, date_due, allowance_awarded) VALUES ('${id(41)}', '${DISHES}', '${ELI}', '${DAY}', true)`);
        expect(await send(kid)).toEqual(['ok']);
        expect(await record()).toEqual([{ ...DONE_AT(TEN)[0], allowance_awarded: true }]);
    });
});

describe('a checkoff taken back before it was sent', () => {
    it('takes back one\'s own', async () => {
        const kid = await away(eli, TEN);
        await check(kid);
        await uncheck(kid);
        expect(await send(kid)).toEqual(['ok', 'ok']);
        expect(await record()).toMatchObject([{ completed_at: null, not_done: false }]);
    });

    it('does not take back someone else\'s, when the chore turned out to be done already', async () => {
        for (const isUndo of [false, true]) {
            await onServer(`DELETE FROM chore_completions`);
            const [kid, parent] = [await away(eli, TEN), await away(dana, ELEVEN)];
            await check(kid);
            const { completionId } = (await check(parent)) as { completionId: string };
            await uncheck(parent, ELI, isUndo ? { id: completionId, at: ELEVEN } : undefined);
            expect(await send(kid)).toEqual(['ok']);
            expect(await send(parent)).toEqual(['ok', 'conflict']);
            expect(await record()).toEqual(DONE_AT(TEN));
        }
    });

    it('is nothing to refuse when someone else took it back first', async () => {
        const kid = await away(eli, TEN);
        await check(kid);
        await send(kid);
        const [one, two] = [await away(dana, ELEVEN), await away(eli, NOON)];
        await uncheck(one);
        await uncheck(two);
        expect(await send(one)).toEqual(['ok']);
        expect(await send(two)).toEqual(['ok']);
        expect(await record()).toMatchObject([{ completed_at: null, not_done: false, marked_by: DANA }]);
    });
});

describe('a change of too many rows', () => {
    it('is refused when it is made, and nothing of it is kept or sent', async () => {
        const parent = await away(dana, TEN);
        const rows = (count: number) => mutate(parent.device, 'setChoreSortOrders', async (writer) => {
            await writer.execute(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?) INSERT INTO task_series (id, name) SELECT 'series-' || i, 'Series' FROM n`, [count]);
        });
        await expect(rows(2001)).rejects.toBeInstanceOf(ChangeTooLargeError);
        expect(await parent.takeUploads()).toEqual([]);
        expect(await parent.rows(`SELECT 1 FROM task_series`)).toEqual([]);

        await check(parent);
        await rows(2000);
        expect((await parent.takeUploads()).map((body) => body.operations.length)).toEqual([3, 2000]);
    });
});
