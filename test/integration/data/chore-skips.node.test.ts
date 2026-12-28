import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    addChore,
    addDays,
    assigneesOn,
    dayToDate,
    removeChore,
    putBackChores,
    skipChores,
    updateChore,
    type Day,
    type Principal,
} from '@family-organizer/data';
import { readChore } from '@family-organizer/data/powersync/chores';
import { setCurrentDevice } from '@family-organizer/data/powersync/current';
import { household, type Household } from '@/test/utils/data-area';
import type { TestDevice } from '@/test/utils/device';
import { DANA, ELI, FAY, seedFamily } from '@/test/utils/family-fixture';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';
import { readChoresForSettlement } from '@/lib/server/allowance-evidence';
import { choresOn } from '@/test/utils/on-device';

// "Not today", entered on a device and carried to the server by the real upload route. Dana, Eli and Fay take turns with
// the pans from Monday, March 9, and only Eli feeds the cat.

const parent: Principal = { type: 'parent', familyMemberId: DANA };
const kid: Principal = { type: 'kid', familyMemberId: ELI };
const MONDAY = '2026-03-09';
const [, TUESDAY, WEDNESDAY, THURSDAY] = Array.from({ length: 4 }, (_, index) => addDays(MONDAY, index)) as [Day, Day, Day, Day];

let server: TestDatabase;
let home: Household;
let pans: string;
let cat: string;
beforeEach(async () => {
    server = await createTestDatabase();
    await seedFamily(server);
    home = household(() => server);
    const device = await home.deviceFor(parent);
    pans = await addChore({ title: 'Pans', startDate: MONDAY, rrule: 'FREQ=DAILY', rotationType: 'daily', weight: 2, assigneeIds: [DANA, ELI, FAY] });
    cat = await addChore({ title: 'Feed the cat', startDate: MONDAY, rrule: 'FREQ=DAILY', weight: 1, assigneeIds: [ELI] });
    await home.sync(device);
});
afterEach(async () => {
    await home.close();
    await server.close();
});

const onServer = async <Row = Record<string, any>>(text: string, params: unknown[] = []) => (await server.sql.query<Row>(text, params as any[])).rows;
const NAMES: Record<string, string> = { [DANA]: 'D', [ELI]: 'E', [FAY]: 'F' };
/** Who a chore falls to on a device, a letter a day from Monday: "." where it is nobody's. */
async function turns(device: TestDevice, choreId: string, count = 7) {
    const chore = (await readChore(device.device.db, choreId))!;
    return Array.from({ length: count }, (_, index) => assigneesOn(chore, dayToDate(addDays(MONDAY, index))).map((id) => NAMES[id]).join('') || '.').join(' ');
}
const backend = (on: TestDevice) => choresOn(on.device);

it('calls several chores off at once with no network, and reads the same on the server and on a second device', async () => {
    const phone = await home.deviceFor(parent, { now: `${TUESDAY}T07:00:00.000Z` });
    expect((await skipChores({ choreIds: [pans, cat], day: TUESDAY, reason: ' The baby came ', today: TUESDAY })).sort()).toEqual([pans, cat].sort());
    expect([await turns(phone, pans), await turns(phone, cat)]).toEqual(['D . E F D E F', 'E . E E E E E']);

    expect(await home.sync(phone)).toEqual([{ ok: true }]);
    expect(await onServer('SELECT chore_id, day::text, reason, entered_on::text, skipped_by FROM chore_skips ORDER BY chore_id = $1 DESC', [pans])).toEqual([
        { chore_id: pans, day: TUESDAY, reason: 'The baby came', entered_on: TUESDAY, skipped_by: DANA },
        { chore_id: cat, day: TUESDAY, reason: 'The baby came', entered_on: TUESDAY, skipped_by: DANA },
    ]);
    const tablet = await home.deviceFor(parent);
    expect([await turns(tablet, pans), await turns(tablet, cat)]).toEqual(['D . E F D E F', 'E . E E E E E']);
    // What pay is worked out from on the server has the same days.
    const settled = await server.db.transaction().execute((trx) => readChoresForSettlement(trx));
    expect(settled.find((chore) => chore.id === pans)!.skips).toMatchObject([{ day: TUESDAY, enteredOn: TUESDAY }]);
});

it('leaves a chore that has been checked off, and says which it called off', async () => {
    const phone = await home.deviceFor(parent, { now: `${TUESDAY}T18:00:00.000Z` });
    await backend(phone).completeChore({ choreId: cat, memberId: ELI, day: TUESDAY, markedBy: DANA });
    expect(await skipChores({ choreIds: [pans, cat], day: TUESDAY, today: TUESDAY })).toEqual([pans]);
    // Asked again, there is nothing left to call off.
    expect(await skipChores({ choreIds: [pans, cat], day: TUESDAY, today: TUESDAY })).toEqual([]);
    expect(await home.sync(phone)).toEqual([{ ok: true }, { ok: true }]);
});

it('cannot be checked off while it is called off, and can again once it is put back', async () => {
    const phone = await home.deviceFor(parent, { now: `${TUESDAY}T18:00:00.000Z` });
    await skipChores({ choreIds: [cat], day: TUESDAY, today: TUESDAY });
    const input = { choreId: cat, memberId: ELI, day: TUESDAY, markedBy: DANA };
    await expect(backend(phone).completeChore(input)).rejects.toThrow('has been skipped');
    await putBackChores([cat], TUESDAY, TUESDAY);
    await backend(phone).completeChore(input);
    expect((await home.sync(phone)).every((result) => result.ok)).toBe(true);
    expect(await onServer('SELECT * FROM chore_skips')).toEqual([]);
});

it('is put back with the turns after it, until the turn that waited has come', async () => {
    const phone = await home.deviceFor(parent, { now: `${WEDNESDAY}T07:00:00.000Z` });
    await skipChores({ choreIds: [pans], day: TUESDAY, today: WEDNESDAY });
    // Wednesday is under way, so Eli has Thursday.
    expect(await turns(phone, pans)).toBe('D . F E D E F');
    await expect(putBackChores([pans], TUESDAY, THURSDAY)).rejects.toThrow('The turn that waited for Pans has come');
    await putBackChores([pans], TUESDAY, WEDNESDAY);
    expect(await turns(phone, pans)).toBe('D E F D E F D');
    expect((await home.sync(phone)).every((result) => result.ok)).toBe(true);
    expect(await turns(await home.deviceFor(parent), pans)).toBe('D E F D E F D');
});

it('is only for parents', async () => {
    const tablet = await home.deviceFor(kid);
    await expect(skipChores({ choreIds: [cat], day: TUESDAY, today: TUESDAY })).rejects.toThrow('not allowed');
    expect(await turns(tablet, cat)).toBe('E E E E E E E');
});

it('goes with the chore when that is deleted', async () => {
    const phone = await home.deviceFor(parent);
    await skipChores({ choreIds: [cat], day: TUESDAY, today: MONDAY });
    await removeChore(cat);
    expect((await home.sync(phone)).every((result) => result.ok)).toBe(true);
    expect(await onServer('SELECT * FROM chore_skips')).toEqual([]);
});

describe('two devices', () => {
    it('that call off the same chore make one skip', async () => {
        const phone = await home.deviceFor(parent, { now: `${TUESDAY}T07:00:00.000Z` });
        await skipChores({ choreIds: [pans], day: TUESDAY, reason: 'Eating out', today: TUESDAY });
        const tablet = await home.deviceFor(parent, { now: `${TUESDAY}T08:00:00.000Z` });
        await skipChores({ choreIds: [pans], day: TUESDAY, reason: 'Pizza', today: TUESDAY });
        expect(await home.sync(phone)).toEqual([{ ok: true }]);
        expect(await home.sync(tablet)).toEqual([{ ok: true }]);
        expect(await onServer('SELECT day::text, reason FROM chore_skips')).toEqual([{ day: TUESDAY, reason: 'Pizza' }]);
        await home.sync(phone);
        expect([await turns(phone, pans), await turns(tablet, pans)]).toEqual(['D . E F D E F', 'D . E F D E F']);
    });

    it('where one calls off what the other has checked off keep both, and the day can be put back', async () => {
        const tablet = await home.deviceFor(kid, { now: `${TUESDAY}T07:30:00.000Z` });
        const phone = await home.deviceFor(parent, { now: `${TUESDAY}T07:00:00.000Z` });
        await backend(tablet).completeChore({ choreId: cat, memberId: ELI, day: TUESDAY });
        await skipChores({ choreIds: [cat], day: TUESDAY, today: TUESDAY });
        expect(await home.sync(tablet)).toEqual([{ ok: true }]);
        expect(await home.sync(phone)).toEqual([{ ok: true }]);
        expect(await onServer('SELECT completed_by, completed_at IS NOT NULL AS done FROM chore_completions')).toEqual([{ completed_by: ELI, done: true }]);
        expect(await turns(phone, cat)).toBe('E . E E E E E');
        await putBackChores([cat], TUESDAY, TUESDAY);
        expect(await turns(phone, cat)).toBe('E E E E E E E');
    });

    it('where one changes who does the chore while the other calls it off keep both, and the turn that waits', async () => {
        const phone = await home.deviceFor(parent, { now: `${TUESDAY}T07:00:00.000Z` });
        const tablet = await home.deviceFor(parent, { now: `${TUESDAY}T07:00:00.000Z` });
        await updateChore(pans, { assigneeIds: [DANA, ELI] }, TUESDAY);
        setCurrentDevice(phone.device);
        await skipChores({ choreIds: [pans], day: TUESDAY, today: TUESDAY });
        for (const device of [phone, tablet, phone]) expect((await home.sync(device)).every((result) => result.ok)).toBe(true);
        expect([await turns(phone, pans), await turns(tablet, pans)]).toEqual(['D . E D E D E', 'D . E D E D E']);
    });
});
