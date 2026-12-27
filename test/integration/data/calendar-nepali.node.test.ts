import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { changeCalendar, changeEvent, confirmNepaliCorrections, leaveNepaliCorrections, occurrencesOf, replacedDates, type CalendarItem, type CalendarItemFields, type DateScope, type Principal, type Repeats } from '@family-organizer/data';
import { setNepaliYears } from '@family-organizer/data/calendar/nepali';
import { readCalendar, toCalendar } from '@family-organizer/data/calendar/reads';
import { deliver, household, type Household } from '@/test/utils/data-area';
import type { TestDevice } from '@/test/utils/device';
import { DANA, ELI, FAY, seedFamily } from '@/test/utils/family-fixture';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';

// Events that keep to a Nepali date, and word of a corrected calendar: done on a device, sent to the real server, and
// read back.

const parent: Principal = { type: 'parent', familyMemberId: DANA };
const kid: Principal = { type: 'kid', familyMemberId: ELI };
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const PUJA = id(202);
const CORRECTION = id(501);
const ORIGINAL_TZ = process.env.TZ;

let server: TestDatabase;
let home: Household;
let device: TestDevice;
beforeEach(async () => {
    process.env.TZ = 'Asia/Kathmandu';
    server = await createTestDatabase();
    await seedFamily(server);
    home = household(() => server);
    device = await home.deviceFor(parent);
});
afterEach(async () => {
    setNepaliYears([]);
    await home.close();
    await server.close();
    process.env.TZ = ORIGINAL_TZ;
});

const events = async () => toCalendar(await readCalendar(device.device.db)).items;
async function dates(first = '2026-01-01', last = '2028-12-31') {
    const items = await events();
    return items.flatMap((item) => occurrencesOf(item, replacedDates(items), new Date(`${first}T00:00:00`), new Date(`${last}T23:59:59`))) as CalendarItem[];
}
const shown = async (first?: string, last?: string) => (await dates(first, last)).map((date) => `${date.startDate.slice(0, 10)} ${date.nepaliStart}`).sort();
async function on(day: string): Promise<CalendarItem> {
    const found = await dates(day, day);
    expect(found).toHaveLength(1);
    return found[0]!;
}
const change = async (item: CalendarItem, scope: DateScope | null, fields: CalendarItemFields, repeats?: Repeats) => changeCalendar(changeEvent(item, await events(), scope, { fields, repeats }).changes);
const puja = (more: CalendarItemFields = {}) => changeCalendar([{ type: 'save', id: PUJA, fields: { title: 'Puja', isAllDay: true, startDate: '2026-06-15', endDate: '2026-06-16', nepaliStart: '2083-03-01', ...more } }]);
const allDay = (startDate: string, endDate: string): CalendarItemFields => ({ isAllDay: true, startDate, endDate });

describe('an event that keeps to a Nepali date', () => {
    afterEach(async () => {
        // Whatever a test did, the server took it.
        expect((await home.sync(device)).every((outcome) => outcome.ok)).toBe(true);
    });

    it('is saved with it, and is on it every year', async () => {
        await puja({ rrule: 'FREQ=YEARLY' });
        expect(await shown()).toEqual(['2026-06-15 2083-03-01', '2027-06-16 2084-03-01', '2028-06-15 2085-03-01']);
        await home.sync(device);
        const { rows } = await server.sql.query(`SELECT start_date, nepali_start, rrule FROM calendar_items`);
        expect(rows).toEqual([{ start_date: '2026-06-15', nepali_start: '2083-03-01', rrule: 'FREQ=YEARLY' }]);
    });

    it('keeps to the Nepali date of the day it is moved to', async () => {
        await puja();
        await change(await on('2026-06-15'), null, allDay('2026-06-19', '2026-06-20'));
        expect(await shown()).toEqual(['2026-06-19 2083-03-05']);
        await change(await on('2026-06-19'), null, { title: 'Big puja' });
        expect(await shown()).toEqual(['2026-06-19 2083-03-05']);
        await change(await on('2026-06-19'), null, { nepaliStart: null });
        expect(await shown()).toEqual(['2026-06-19 null']);
    });

    // Asar has 32 days in 2083, and 31 in the two years after it, whose Saun 1 is on July 17, 2027, and July 16, 2028.
    const ON_THE_32ND = ['2026-07-16 2083-03-32', '2027-07-17 2084-03-32', '2028-07-16 2085-03-32'];
    const lastOfAsar = () => puja({ ...allDay('2026-07-16', '2026-07-17'), nepaliStart: '2083-03-32', rrule: 'FREQ=YEARLY' });

    it('still means the 32nd when it is changed in a year without one', async () => {
        await lastOfAsar();
        expect(await shown()).toEqual(ON_THE_32ND);
        await change(await on('2027-07-17'), 'all', { title: 'Last of Asar' });
        expect((await events()).map((item) => item.nepaliStart)).toEqual(['2083-03-32']);
        expect(await shown()).toEqual(ON_THE_32ND);
    });

    it('goes on meaning it from a year without one', async () => {
        await lastOfAsar();
        await change(await on('2027-07-17'), 'following', { title: 'Last of Asar' });
        expect((await events()).map((item) => item.nepaliStart).sort()).toEqual(['2083-03-32', '2084-03-32']);
        expect(await shown()).toEqual(ON_THE_32ND);
    });

    it('is moved from the date it means, and not from the 1st it was put on', async () => {
        await lastOfAsar();
        // From Asar 32, on Saun 1, to Saun 5: a month on, and to the 5th.
        await change(await on('2027-07-17'), 'all', allDay('2027-07-21', '2027-07-22'));
        expect((await shown()).map((date) => date.slice(11))).toEqual(['2083-04-05', '2084-04-05', '2085-04-05']);
    });

    it('is on the last day of the month from now on, on every date of it', async () => {
        await puja({ ...allDay('2026-07-16', '2026-07-17'), nepaliStart: '2083-03-32', rrule: 'FREQ=MONTHLY;COUNT=4', exdates: ['2026-09-17'] });
        // Bhadau, with 31 days, is taken out on Asoj 1.
        expect(await shown()).toEqual(['2026-07-16 2083-03-32', '2026-08-17 2083-04-32', '2026-10-18 2083-06-32']);
        await change(await on('2026-07-16'), 'all', { nepaliStart: '2083-03-last' });
        expect(await shown()).toEqual(['2026-07-16 2083-03-last', '2026-08-16 2083-04-last', '2026-10-17 2083-06-last']);
        await home.sync(device);
        expect((await server.sql.query(`SELECT nepali_start, exdates FROM calendar_items`)).rows).toEqual([{ nepali_start: '2083-03-last', exdates: ['2026-09-16'] }]);
        // One of them moved by itself keeps to where it was put.
        await change(await on('2026-08-16'), 'single', allDay('2026-08-15', '2026-08-16'));
        await change(await on('2026-10-17'), 'following', { title: 'Rent' });
        expect(await shown()).toEqual(['2026-07-16 2083-03-last', '2026-08-15 2083-04-30', '2026-10-17 2083-06-last']);
    });

    it('is on the first Saturday of every Nepali month, and on the second once it is moved to that', async () => {
        await puja({ startDate: '2027-01-16', endDate: '2027-01-17', nepaliStart: '2083-10-sat-1', rrule: 'FREQ=MONTHLY' });
        const days = async () => (await dates('2027-01-01', '2027-05-10')).map((date) => date.startDate).sort();
        expect(await days()).toEqual(['2027-01-16', '2027-02-13', '2027-03-20', '2027-04-17']);
        // One of them alone, and then that and the later ones.
        await change(await on('2027-02-13'), 'single', allDay('2027-02-14', '2027-02-15'));
        expect(await days()).toEqual(['2027-01-16', '2027-02-14', '2027-03-20', '2027-04-17']);
        await change(await on('2027-03-20'), 'following', allDay('2027-03-27', '2027-03-28'));
        expect(await days()).toEqual(['2027-01-16', '2027-02-14', '2027-03-27', '2027-04-24']);
        expect((await on('2027-04-24')).nepaliStart).toBe('2084-01-sat-2');
    });

    it('moves on the Nepali calendar, each year of it', async () => {
        await puja({ rrule: 'FREQ=YEARLY' });
        // From Asar 1 to Saun 3 in 2084.
        await change(await on('2027-06-16'), 'all', allDay('2027-07-19', '2027-07-20'));
        expect((await shown()).map((date) => date.slice(11))).toEqual(['2083-04-03', '2084-04-03', '2085-04-03']);
        await change(await on('2027-07-19'), 'following', allDay('2027-07-18', '2027-07-19'));
        expect((await shown()).map((date) => date.slice(11))).toEqual(['2083-04-03', '2084-04-02', '2085-04-02']);
    });

    it('is changed for one year alone', async () => {
        await puja({ rrule: 'FREQ=YEARLY' });
        await change(await on('2027-06-16'), 'single', allDay('2027-06-17', '2027-06-18'));
        expect(await shown()).toEqual(['2026-06-15 2083-03-01', '2027-06-17 2084-03-02', '2028-06-15 2085-03-01']);
    });

    it('is tied for all of its years at once, and set loose again', async () => {
        await puja({ nepaliStart: null, rrule: 'FREQ=YEARLY' });
        expect(await shown()).toEqual(['2026-06-15 null', '2027-06-15 null', '2028-06-15 null']);
        await change(await on('2028-06-15'), 'all', { nepaliStart: '2085-03-01' });
        expect(await shown()).toEqual(['2026-06-15 2083-03-01', '2027-06-16 2084-03-01', '2028-06-15 2085-03-01']);
        await change(await on('2027-06-16'), 'all', { nepaliStart: null });
        expect(await shown()).toEqual(['2026-06-15 null', '2027-06-15 null', '2028-06-15 null']);
    });

    it('keeps to none once it is on every week', async () => {
        await puja();
        await change(await on('2026-06-15'), null, {}, { rrule: 'FREQ=WEEKLY' });
        expect(await shown('2026-06-01', '2026-06-30')).toEqual(['2026-06-15 null', '2026-06-22 null', '2026-06-29 null']);
    });
});

describe('word of a corrected calendar', () => {
    const correction = async () => (await server.sql.query<Record<string, unknown>>(`SELECT confirmed_by, confirmed_at FROM nepali_corrections`)).rows;
    beforeEach(async () => {
        await server.sql.query(`INSERT INTO nepali_corrections (id, changes) VALUES ($1, '{"months":[],"moved":[],"stayed":[]}')`, [CORRECTION]);
        await deliver(server, device);
    });

    it('is confirmed by one parent, for all of them, with a line in the history', async () => {
        await confirmNepaliCorrections([CORRECTION]);
        expect((await home.sync(device)).every((outcome) => outcome.ok)).toBe(true);
        expect(await correction()).toEqual([{ confirmed_by: DANA, confirmed_at: expect.any(String) }]);
        const { rows } = await server.sql.query(`SELECT summary, actor_id FROM history_events WHERE action_type = 'nepali_dates_confirmed'`);
        expect(rows).toEqual([{ summary: 'Confirmed the corrected Nepali dates', actor_id: DANA }]);
    });

    it('stays confirmed by whoever was first', async () => {
        await server.sql.query(`UPDATE nepali_corrections SET confirmed_by = $1, confirmed_at = '2026-12-01T00:00:00Z'`, [FAY]);
        await confirmNepaliCorrections([CORRECTION]);
        expect((await home.sync(device)).every((outcome) => outcome.ok)).toBe(true);
        expect(await correction()).toEqual([{ confirmed_by: FAY, confirmed_at: '2026-12-01T00:00:00.000Z' }]);
    });

    it('is left to the others by a parent, once, and not after it was confirmed', async () => {
        const left = async () => (await server.sql.query(`SELECT correction_id, family_member_id FROM nepali_corrections_left`)).rows;
        await leaveNepaliCorrections([CORRECTION]);
        await leaveNepaliCorrections([CORRECTION]);
        expect((await home.sync(device)).every((outcome) => outcome.ok)).toBe(true);
        expect(await left()).toEqual([{ correction_id: CORRECTION, family_member_id: DANA }]);
        expect(await correction()).toEqual([{ confirmed_by: null, confirmed_at: null }]);

        await server.sql.query(`DELETE FROM nepali_corrections_left`);
        await deliver(server, device);
        await confirmNepaliCorrections([CORRECTION]);
        await leaveNepaliCorrections([CORRECTION]);
        await home.sync(device);
        expect(await left()).toEqual([]);
    });

    it('is not a kid’s to confirm or to leave', async () => {
        const theirs = await home.deviceFor(kid);
        await expect(leaveNepaliCorrections([CORRECTION])).rejects.toMatchObject({ reason: 'not_allowed', table: 'nepali_corrections_left' });
        await expect(confirmNepaliCorrections([CORRECTION])).rejects.toMatchObject({ reason: 'not_allowed', table: 'nepali_corrections' });
        await home.sync(theirs);
        expect(await correction()).toEqual([{ confirmed_by: null, confirmed_at: null }]);
    });
});
