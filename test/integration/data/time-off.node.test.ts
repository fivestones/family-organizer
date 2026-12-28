import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    addChore,
    addDays,
    assigneesOn,
    cancelTimeOff,
    dayToDate,
    removeFamilyMember,
    saveTimeOff,
    updateChore,
    type ChoreCompletionInput,
    type Day,
    type Principal,
    type TimeOffChange,
} from '@family-organizer/data';
import { readChore } from '@family-organizer/data/powersync/chores';
import { household, type Household } from '@/test/utils/data-area';
import type { TestDevice } from '@/test/utils/device';
import { DANA, ELI, FAY, seedFamily } from '@/test/utils/family-fixture';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';
import { readChoresForSettlement } from '@/lib/server/allowance-evidence';
import { choresOn } from '@/test/utils/on-device';

// Time off, entered on a device and carried to the server by the real upload route. Dana, Eli and Fay take turns with
// the pans from Monday, March 9, and only Eli feeds the cat.

const parent: Principal = { type: 'parent', familyMemberId: DANA };
const MONDAY = '2026-03-09';
const [, TUESDAY, WEDNESDAY, THURSDAY, FRIDAY] = Array.from({ length: 5 }, (_, index) => addDays(MONDAY, index)) as [Day, Day, Day, Day, Day];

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
const completeChore = (on: TestDevice, input: Omit<ChoreCompletionInput, 'markedBy'>) => choresOn(on.device).completeChore({ ...input, markedBy: DANA });
const away = (overrides: Partial<TimeOffChange> = {}): TimeOffChange => ({ memberId: ELI, firstDay: TUESDAY, returnDay: FRIDAY, everyChore: true, coverBy: FAY, owesTurns: false, jobs: [], ...overrides });

it('is entered with no network, and reads the same on the server, on a second device and after a restart', async () => {
    const phone = await home.deviceFor(parent);
    const id = await saveTimeOff(away({ owesTurns: true }), MONDAY);
    expect(await turns(phone, cat)).toBe('E F F F E E E');
    expect(await turns(phone, pans)).toBe('D F F D E E D');

    expect(await home.sync(phone)).toEqual([{ ok: true }]);
    expect(await onServer('SELECT id, family_member_id, first_day::text, return_day::text, every_chore, cover_by, owes_from::text, created_by FROM time_off')).toEqual([
        { id, family_member_id: ELI, first_day: TUESDAY, return_day: FRIDAY, every_chore: true, cover_by: FAY, owes_from: MONDAY, created_by: DANA },
    ]);
    // Nothing is said about a chore that goes by the time off itself.
    expect(await onServer('SELECT * FROM time_off_jobs')).toEqual([]);
    const tablet = await home.deviceFor(parent);
    expect([await turns(tablet, cat), await turns(tablet, pans)]).toEqual(['E F F F E E E', 'D F F D E E D']);
});

it('is saved over checkoffs from another device, which keep their days and their credit', async () => {
    const tablet = await home.deviceFor(parent, { now: `${WEDNESDAY}T18:00:00.000Z` });
    // Tuesday's pans were Eli's. He also fed the cat then, and Fay did on Wednesday.
    await completeChore(tablet, { choreId: cat, memberId: ELI, day: TUESDAY });
    await home.sync(tablet);
    await onServer(`INSERT INTO chore_completions (id, chore_id, completed_by, date_due, completed_at) VALUES (gen_random_uuid(), $1, $2, '${WEDNESDAY}', '${WEDNESDAY}T07:00:00Z')`, [cat, FAY]);
    await home.sync(tablet);

    await saveTimeOff(away({ coverBy: DANA }), WEDNESDAY);
    expect(await home.sync(tablet)).toEqual([{ ok: true }]);
    expect(await turns(tablet, cat)).toBe('E E F D E E E');
    // Nobody owes Tuesday's pans, which were not done.
    expect(await turns(tablet, pans)).toBe('D . F D E F D');
    expect(await onServer('SELECT chore_id, cover, cover_by, days FROM time_off_jobs ORDER BY days::text')).toEqual(
        expect.arrayContaining([
            { chore_id: cat, cover: null, cover_by: null, days: { [TUESDAY]: ELI, [WEDNESDAY]: FAY } },
            { chore_id: pans, cover: null, cover_by: null, days: { [TUESDAY]: null } },
        ])
    );
});

it('undoes a checkoff of theirs only when asked to, with a history entry', async () => {
    const tablet = await home.deviceFor(parent, { now: `${WEDNESDAY}T18:00:00.000Z` });
    const { completionId } = (await completeChore(tablet, { choreId: cat, memberId: ELI, day: TUESDAY })) as { completionId: string };
    await saveTimeOff(away({ takeBack: [completionId] }), WEDNESDAY);
    expect(await home.sync(tablet)).toEqual([{ ok: true }, { ok: true }]);
    expect(await onServer('SELECT completed_at FROM chore_completions')).toEqual([{ completed_at: null }]);
    expect(await onServer('SELECT action_type FROM history_events WHERE chore_id = $1 ORDER BY occurred_at, action_type', [cat])).toEqual([{ action_type: 'chore_marked_done' }, { action_type: 'chore_marked_undone' }]);
    expect(await turns(tablet, cat)).toBe('E . F F E E E');
});

it('covers a chore added after it, and lets whoever stands in check it off and nobody else', async () => {
    const device = await home.deviceFor(parent, { now: `${TUESDAY}T08:00:00.000Z` });
    await saveTimeOff(away(), TUESDAY);
    const plants = await addChore({ title: 'Water the plants', startDate: MONDAY, rrule: 'FREQ=DAILY', assigneeIds: [ELI] });
    expect(await turns(device, plants)).toBe('E F F F E E E');
    await expect(completeChore(device, { choreId: plants, memberId: ELI, day: TUESDAY })).rejects.toThrow('no longer assigned');
    await completeChore(device, { choreId: plants, memberId: FAY, day: TUESDAY });
    expect((await home.sync(device)).every((result) => result.ok)).toBe(true);
});

it('from chosen chores alone, covers each as it was told to', async () => {
    const device = await home.deviceFor(parent);
    const id = await saveTimeOff(away({ everyChore: false, coverBy: null, jobs: [{ choreId: pans, cover: { kind: 'none' } }, { choreId: cat, cover: { kind: 'person', memberId: DANA } }] }), MONDAY);
    expect([await turns(device, pans), await turns(device, cat)]).toEqual(['D . F D E F D', 'E D D D E E E']);
    // The pans are taken out of it, and the cat goes to Fay.
    await saveTimeOff(away({ id, everyChore: false, coverBy: null, jobs: [{ choreId: cat, cover: { kind: 'person', memberId: FAY } }] }), MONDAY);
    expect([await turns(device, pans), await turns(device, cat)]).toEqual(['D E F D E F D', 'E F F F E E E']);
    expect(await home.sync(device)).toEqual([{ ok: true }, { ok: true }]);
    expect(await onServer('SELECT chore_id, cover, cover_by FROM time_off_jobs')).toEqual([{ chore_id: cat, cover: 'person', cover_by: FAY }]);
});

describe('two devices', () => {
    async function both() {
        const phone = await home.deviceFor(parent);
        const id = await saveTimeOff(away(), MONDAY);
        await home.sync(phone);
        return { phone, tablet: await home.deviceFor(parent), id };
    }

    it('that change different things about one time off keep both', async () => {
        const { phone, tablet, id } = await both();
        home.use(phone);
        await saveTimeOff(away({ id, returnDay: THURSDAY }), MONDAY);
        home.use(tablet);
        await saveTimeOff(away({ id, coverBy: DANA }), MONDAY);
        await home.sync(tablet);
        await home.sync(phone);
        await home.sync(tablet);
        for (const device of [phone, tablet]) expect(await turns(device, cat)).toBe('E D D E E E E');
    });

    it('settle on it being gone when one of them removed it', async () => {
        const { phone, tablet, id } = await both();
        home.use(phone);
        await cancelTimeOff(id);
        home.use(tablet);
        await saveTimeOff(away({ id, coverBy: DANA, jobs: [{ choreId: pans, cover: { kind: 'none' } }] }), MONDAY);
        await home.sync(phone);
        await home.sync(tablet);
        await home.sync(phone);
        for (const device of [phone, tablet]) expect([await turns(device, cat), await turns(device, pans)]).toEqual(['E E E E E E E', 'D E F D E F D']);
        expect(await onServer('SELECT id FROM time_off')).toEqual([]);
        home.use(tablet);
        await expect(saveTimeOff(away({ id }), MONDAY)).rejects.toThrow('has been removed');
    });

    it('can each enter time off for the same days, and the later of the two counts', async () => {
        const phone = await home.deviceFor(parent, { now: `${MONDAY}T08:00:00.000Z` });
        const tablet = await home.deviceFor(parent, { now: `${MONDAY}T09:00:00.000Z` });
        home.use(phone);
        await saveTimeOff(away(), MONDAY);
        home.use(tablet);
        await saveTimeOff(away({ coverBy: DANA, returnDay: THURSDAY }), MONDAY);
        await home.sync(tablet);
        await home.sync(phone);
        await home.sync(tablet);
        for (const device of [phone, tablet]) expect(await turns(device, cat)).toBe('E D D F E E E');
    });
});

it('keeps to its dates when the chore itself is changed inside them', async () => {
    const device = await home.deviceFor(parent);
    await saveTimeOff(away(), MONDAY);
    // From Wednesday, Dana is off the pans. Wednesday stays Fay's, and Thursday is Eli's, which Fay covers.
    await updateChore(pans, { assigneeIds: [ELI, FAY] }, WEDNESDAY);
    expect(await turns(device, pans)).toBe('D F F F F E F');
});

describe('when someone leaves the family', () => {
    it('whoever they were to cover for has no one, and their own time off goes with them', async () => {
        const device = await home.deviceFor(parent, { now: `${THURSDAY}T08:00:00.000Z` });
        await completeChore(device, { choreId: cat, memberId: FAY, day: THURSDAY });
        await saveTimeOff(away({ jobs: [{ choreId: pans, cover: { kind: 'person', memberId: FAY } }], coverPast: true }), THURSDAY);
        await saveTimeOff(away({ memberId: FAY, firstDay: FRIDAY, returnDay: addDays(FRIDAY, 1), coverBy: null }), THURSDAY);
        await home.sync(device);
        await removeFamilyMember(FAY);
        expect(await turns(device, cat, 5)).toBe('E . . . E');
        expect((await home.sync(device)).every((result) => result.ok)).toBe(true);
        const rows = await onServer('SELECT o.cover_by, j.cover, j.cover_by AS job_cover_by, j.days FROM time_off o LEFT JOIN time_off_jobs j ON j.time_off_id = o.id');
        expect(rows).toEqual(expect.arrayContaining([expect.objectContaining({ cover_by: null, cover: 'person', job_cover_by: null })]));
        expect(JSON.stringify(rows)).not.toContain(FAY);
    });

    it('the server forgets them from days they had done, even when no device said so', async () => {
        const device = await home.deviceFor(parent, { now: `${THURSDAY}T08:00:00.000Z` });
        await onServer(`INSERT INTO chore_completions (id, chore_id, completed_by, date_due, completed_at) VALUES (gen_random_uuid(), $1, $2, '${TUESDAY}', '${TUESDAY}T07:00:00Z')`, [cat, FAY]);
        await home.sync(device);
        await saveTimeOff(away({ coverBy: DANA }), THURSDAY);
        await home.sync(device);
        await onServer('DELETE FROM family_members WHERE id = $1', [FAY]);
        const [row] = await onServer('SELECT days FROM time_off_jobs WHERE chore_id = $1', [cat]);
        expect(row!.days).toEqual({ [TUESDAY]: null, [WEDNESDAY]: null });
    });
});

it('is for parents to enter, for dates that follow one another', async () => {
    await home.deviceFor(parent);
    await expect(saveTimeOff(away({ returnDay: TUESDAY }), MONDAY)).rejects.toThrow('must come after');
    await expect(saveTimeOff(away({ everyChore: false }), MONDAY)).rejects.toThrow('at least one chore');
    await home.deviceFor({ type: 'kid', familyMemberId: ELI });
    await expect(saveTimeOff(away(), MONDAY)).rejects.toThrow();
});

describe('one that repeats', () => {
    // Eli is away from Tuesday until Friday, every week.
    const everyWeek = (overrides: Partial<TimeOffChange> = {}) => away({ repeatWeeks: 1, coverBy: null, ...overrides });

    it('reads the same on the server and on a second device, and covers a chore given to them weeks later', async () => {
        const phone = await home.deviceFor(parent);
        const id = await saveTimeOff(everyWeek({ jobs: [{ choreId: cat, cover: { kind: 'person', memberId: FAY } }], lastDay: addDays(MONDAY, 22) }), MONDAY);
        const bins = await addChore({ title: 'Bins', startDate: addDays(MONDAY, 14), rrule: 'FREQ=DAILY', weight: 1, assigneeIds: [ELI] });
        expect(await home.sync(phone)).toEqual([{ ok: true }, { ok: true }]);
        expect(await onServer('SELECT id, first_day::text, return_day::text, repeat_weeks, days_here::text[], last_day::text, from_afternoon FROM time_off')).toEqual([
            { id, first_day: TUESDAY, return_day: FRIDAY, repeat_weeks: 1, days_here: [], last_day: addDays(MONDAY, 22), from_afternoon: false },
        ]);
        const tablet = await home.deviceFor(parent);
        for (const device of [phone, tablet]) {
            expect(await turns(device, cat, 28)).toBe('E F F F E E E E F F F E E E E F F F E E E E F E E E E E');
            expect((await turns(device, bins, 28)).slice(28)).toBe('E . . . E E E E . E E E E E');
            expect(await turns(device, pans, 14)).toBe('D F F D E F D E F D F F D E');
        }
        const chores = await server.db.transaction().execute((trx) => readChoresForSettlement(trx));
        const onDevice = await readChore(tablet.device.db, cat);
        expect(chores.find((chore) => chore.id === cat)).toEqual(onDevice);
    });

    it('of someone who visits is stored as entered, and is every day but those here', async () => {
        const device = await home.deviceFor(parent);
        const [here, night] = [MONDAY, FRIDAY];
        await saveTimeOff(everyWeek({ firstDay: MONDAY, returnDay: addDays(MONDAY, 7), daysHere: [here, night] }), MONDAY);
        expect(await turns(device, cat, 14)).toBe('E . . . E . . E . . . E . .');
        await home.sync(device);
        expect(await onServer('SELECT days_here::text[] FROM time_off')).toEqual([{ days_here: [here, night] }]);
    });

    it('goes by the day before for a morning chore, on the server too', async () => {
        const device = await home.deviceFor(parent);
        await updateChore(cat, { timing: { mode: 'before_time', time: '08:00' } }, MONDAY);
        await saveTimeOff(everyWeek({ fromAfternoon: true, coverBy: FAY }), MONDAY);
        // Tuesday's breakfast is his, before he goes, and Friday's is not, since he comes home after it.
        expect(await turns(device, cat)).toBe('E E F F F E E');
        expect(await turns(device, pans)).toBe('D F F D E F D');
        await home.sync(device);
        const chores = await server.db.transaction().execute((trx) => readChoresForSettlement(trx));
        expect(chores.find((chore) => chore.id === cat)).toEqual(await readChore(device.device.db, cat));
    });

    it('can be stopped, which leaves what is over, or taken away', async () => {
        const device = await home.deviceFor(parent, { now: `${addDays(MONDAY, 9)}T08:00:00.000Z` });
        const id = await saveTimeOff(everyWeek({ coverBy: FAY }), MONDAY);
        await cancelTimeOff(id, addDays(MONDAY, 9));
        expect(await turns(device, cat, 21)).toBe('E F F F E E E E F E E E E E E E E E E E E');
        await home.sync(device);
        expect(await onServer('SELECT last_day::text FROM time_off')).toEqual([{ last_day: addDays(MONDAY, 8) }]);
        await cancelTimeOff(id);
        expect(await turns(device, cat, 9)).toBe('E E E E E E E E E');
        await home.sync(device);
        expect(await onServer('SELECT * FROM time_off')).toEqual([]);
    });

    it('is refused when they are never here, or when it ends before it begins', async () => {
        await home.deviceFor(parent);
        await expect(saveTimeOff(everyWeek({ returnDay: addDays(TUESDAY, 7) }), MONDAY)).rejects.toThrow('at least one day before it comes round again');
        await expect(saveTimeOff(everyWeek({ lastDay: MONDAY }), MONDAY)).rejects.toThrow('last day');
    });
});
