import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays } from '@family-organizer/data/chores/family-day';
import { nepaliCalendarWith } from '@family-organizer/data/calendar/nepali';
import { checkNepaliCalendar, correctNepaliCalendar, forgetWhatWasAsked, nepaliCalendarConcern, yearsDue } from '@/lib/server/nepali-calendar';
import { agreedYear, ashesh, fetchPage, hamroPatro, monthOf, NEPALI_SOURCES, NOT_OUT, rat32, sambat, type PublishedYear } from '@/lib/server/nepali-sources';
import { seedFamily } from '@/test/utils/family-fixture';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';

// The server's Nepali calendar: reading the published ones, and correcting its own by them. The pages here are made up,
// in the form each site has them.

const NOW = new Date('2026-12-27T06:00:00.000Z');
const FIRST_OF_2084 = '2027-04-14';
const LENGTHS_2084 = [31, 31, 32, 31, 31, 30, 30, 30, 29, 30, 30, 30];
const LENGTHS_2085 = [31, 32, 31, 32, 30, 31, 30, 30, 29, 30, 30, 30];
const AS_EXPECTED = nepaliCalendarWith([]);
const expectedMonths = (year: number, calendar = AS_EXPECTED) => Array.from({ length: 12 }, (_, month) => calendar.fromNepali({ year, month, date: 1 })!);
const lengthsHeld = (year: number) => Array.from({ length: 12 }, (_, month) => AS_EXPECTED.monthLength(year, month)!);

const firstsOf = (first: string, lengths: readonly number[]) => lengths.map((_, month) => addDays(first, lengths.slice(0, month).reduce((sum, length) => sum + length, 0)));
const inDevanagari = (value: number) => String(value).replace(/\d/g, (digit) => '०१२३४५६७८९'[Number(digit)]!);
const datesOf = (first: string, length: number) => Array.from({ length }, (_, index) => ({ date: index + 1, day: addDays(first, index) }));

/** The three sites, each saying what it is given of a year, and the table of those the committee has settled. */
function sites(said: { hamro?: Record<number, readonly number[]>; rat32?: Record<number, readonly number[]>; ashesh?: Record<number, readonly number[]>; committees?: Record<number, readonly number[]> }) {
    const firstOf = (year: number, by: Record<number, readonly number[]>) => {
        let first = AS_EXPECTED.fromNepali({ year: 2083, month: 0, date: 1 })!;
        for (let before = 2083; before < year; before += 1) first = addDays(first, (by[before] ?? lengthsHeld(before)).reduce((sum, length) => sum + length, 0));
        return first;
    };
    const month = (year: number, index: number, by: Record<number, readonly number[]>) => {
        const lengths = by[year] ?? lengthsHeld(year);
        return datesOf(firstsOf(firstOf(year, by), lengths)[index]!, lengths[index]!);
    };
    return vi.fn(async (url: string) => {
        const { hostname, pathname, searchParams } = new URL(url);
        if (hostname === 'raw.githubusercontent.com') {
            if (!said.committees) throw new Error('down');
            return tableOf(Object.entries(said.committees).map(([year, lengths]) => `${year},${firstOf(Number(year), said.committees!)},${lengths.join(',')},verified,npns-panchang-${year} open-datasets,read month by month`));
        }
        if (hostname === 'www.hamropatro.com') {
            if (!said.hamro) throw new Error('down');
            const [year, middle] = pathname.split('/').slice(-2).map(Number) as [number, number];
            const days = [middle - 2, middle - 1, middle].flatMap((index) => month(year, index, said.hamro!).map(({ date, day }) => {
                const [ad, monthAd, dayAd] = day.split('-').map(Number);
                return `{"year_ad":${ad},"month_ad":${monthAd},"day_ad":${dayAd},"year_bs":${year},"month_bs":${index + 1},"day_bs":${date},"inMonth":true}`;
            }));
            return `<script>{"days":[${days.concat(days.slice(0, 5)).join(',')}]}</script>`;
        }
        const year = Number(searchParams.get('year'));
        if (hostname === 'nepalicalendar.rat32.com') {
            if (!said.rat32) throw new Error('down');
            const cells = month(year, Number(searchParams.get('month')) - 1, said.rat32).map(({ date, day }) => `<div class="cells" id="Cell1"><div id="nday"><font color='black'>${inDevanagari(date)}</font></div><div id="eday"><br /><font>${Number(day.slice(8))}</font></div></div>`);
            // Its last days wrap round to the empty places at the top.
            return `<div class="cells"><div id="nday"> </div><div id="eday"></div></div>${cells.slice(30).join('')}${cells.slice(0, 30).join('')}`;
        }
        if (!said.ashesh) throw new Error('down');
        const index = ['Baishakh', 'Jestha', 'Ashadh', 'Shrawan', 'Bhadra', 'Ashwin', 'Kartik', 'Mangsir', 'Poush', 'Magh', 'Falgun', 'Chaitra'].indexOf(searchParams.get('month')!);
        return month(year, index, said.ashesh).map(({ date, day }) => `<div class='date_np' style='color: red'>${date}</div><div class='tithi'>Astami</div><div class='date_en'>${Number(day.slice(8))}</div></td>`).join('');
    });
}
const tableOf = (rows: string[]) => ['bs_year,baisakh1_ad,m01,m02,m03,m04,m05,m06,m07,m08,m09,m10,m11,m12,evidence,sources,notes', ...rows, ''].join('\n');
const PUBLISHED = { 2084: LENGTHS_2084, 2085: LENGTHS_2085 };

describe('a published calendar', () => {
    it.each(NEPALI_SOURCES.map((source) => [source.name, source] as const))('%s is read a year at a time', async (_name, source) => {
        const get = sites({ hamro: PUBLISHED, rat32: PUBLISHED, ashesh: PUBLISHED, committees: PUBLISHED });
        expect(await source.read(2084, expectedMonths(2084), get)).toEqual({ first: FIRST_OF_2084, lengths: LENGTHS_2084 });
        expect(get).toHaveBeenCalledTimes(source === hamroPatro ? 4 : source === sambat ? 1 : 12);
    });

    it('is not believed when a page is for another month, or lacks a date', async () => {
        const always = sites({ rat32: {}, ashesh: {} });
        // The site ignores what it is asked, and shows this month.
        expect(await rat32.read(2084, expectedMonths(2084), () => always('https://nepalicalendar.rat32.com/index_nep.php?year=2083&month=9'))).toBeNull();
        expect(await ashesh.read(2084, expectedMonths(2084), async () => '<html>Moved</html>')).toBeNull();
        const cells = datesOf('2027-06-15', 32).map(({ date, day }) => ({ date, on: Number(day.slice(8)) }));
        expect(monthOf(cells, '2027-06-16')).toEqual({ first: '2027-06-15', length: 32 });
        expect(monthOf(cells.filter(({ date }) => date !== 12), '2027-06-16')).toBeNull();
        expect(monthOf(cells, '2027-07-01')).toBeNull();
    });

    it('counts where two say the same', () => {
        const [one, other]: PublishedYear[] = [{ first: FIRST_OF_2084, lengths: LENGTHS_2084 }, { first: FIRST_OF_2084, lengths: LENGTHS_2085 }];
        expect(agreedYear([one!, other!, { ...one! }])).toEqual({ ...one, isSettled: false });
        expect(agreedYear([one!, other!, null])).toBeNull();
        expect(agreedYear([null, null, null])).toBeNull();
    });

    it('gives way to the committee’s own, once one of the sites has that too', () => {
        const [one, other]: PublishedYear[] = [{ first: FIRST_OF_2084, lengths: LENGTHS_2084 }, { first: FIRST_OF_2084, lengths: LENGTHS_2085 }];
        expect(agreedYear([other!, { ...other! }, one!], { ...one! })).toEqual({ ...one, isSettled: true });
        // Two that still have the old guess are not to be gone by either.
        expect(agreedYear([other!, { ...other! }, null], one!)).toBeNull();
    });

    it('is the committee’s only for a year read off the committee’s own', async () => {
        const read = (...rows: string[]) => sambat.read(2084, expectedMonths(2084), async () => tableOf(rows));
        const row = (evidence: string, sources: string, first = FIRST_OF_2084, lengths = LENGTHS_2084) => `2084,${first},${lengths.join(',')},${evidence},${sources},`;
        expect(await read(row('verified', 'npns-panchang-2084 open-datasets'))).toEqual({ first: FIRST_OF_2084, lengths: LENGTHS_2084 });
        expect(await read(row('consensus', 'open-datasets'))).toBe(NOT_OUT);
        expect(await read(row('verified', 'surya-panchanga-2084'))).toBe(NOT_OUT);
        expect(await read()).toBe(NOT_OUT);
        expect(await read(row('verified', 'npns-panchang-2084', '2027-05-14'))).toBeNull();
        expect(await read(row('verified', 'npns-panchang-2084', FIRST_OF_2084, [33, ...LENGTHS_2084.slice(1)]))).toBeNull();
        expect(await sambat.read(2084, expectedMonths(2084), async () => '<html>404</html>')).toBeNull();
    });

    it('is fetched without saying who asks, and not when it is no page', async () => {
        const fetchImpl = vi.fn(async (..._asked: unknown[]) => new Response('<html>असार</html>'));
        expect(await fetchPage('https://example.test/a', { fetchImpl: fetchImpl as never, pauseMs: 0 })).toBe('<html>असार</html>');
        expect((fetchImpl.mock.calls[0]![1] as RequestInit).headers).toEqual({ 'User-Agent': 'Mozilla/5.0 (compatible; calendar-check)', Accept: 'text/html' });
        await expect(fetchPage('https://example.test/a', { fetchImpl: (async () => new Response('no', { status: 503 })) as never, pauseMs: 0 })).rejects.toThrow('example.test answered 503.');
        await expect(fetchPage('https://example.test/a', { fetchImpl: (async () => new Response('x'.repeat(9 * 1024 * 1024))) as never, pauseMs: 0 })).rejects.toThrow('far more than a page');
    });
});

describe('the server’s Nepali calendar', () => {
    let database: TestDatabase;
    beforeEach(async () => {
        forgetWhatWasAsked();
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        database = await createTestDatabase();
        await seedFamily(database);
        await database.sql.exec(`INSERT INTO settings (name, value) VALUES ('householdTimeZone', '"Asia/Kathmandu"') ON CONFLICT (name) DO UPDATE SET value = excluded.value`);
    });
    afterEach(async () => {
        vi.restoreAllMocks();
        await database.close();
    });
    const rows = async <T = Record<string, any>>(text: string) => (await database.sql.query<T>(text)).rows;
    const addEvent = (title: string, columns: Record<string, string>) =>
        database.sql.query(`INSERT INTO calendar_items (id, title, ${Object.keys(columns).join(', ')}) VALUES (gen_random_uuid(), $1, ${Object.keys(columns).map((_, index) => `$${index + 2}`).join(', ')})`, [title, ...Object.values(columns)]);

    it('takes what two of three say, moves the events that keep to it, and leaves word for the parents', async () => {
        await addEvent('Puja', { start_date: '2027-06-16', end_date: '2027-06-17', nepali_start: '2084-03-01' });
        await addEvent('Dentist', { start_date: '2027-06-16', end_date: '2027-06-17' });
        await addEvent('Rice', { starts_at: '2027-06-16T01:15:00Z', ends_at: '2027-06-16T02:15:00Z', nepali_start: '2084-03-01' });

        const said = { hamro: PUBLISHED, rat32: PUBLISHED, ashesh: {} };
        expect(await checkNepaliCalendar(database.db, { now: NOW, get: sites(said) })).toEqual([2084, 2085]);

        expect(await rows(`SELECT year, month_lengths FROM nepali_years ORDER BY year`)).toEqual([
            { year: 2083, month_lengths: lengthsHeld(2083) },
            { year: 2084, month_lengths: LENGTHS_2084 },
            { year: 2085, month_lengths: LENGTHS_2085 },
        ]);
        expect(await rows(`SELECT title, start_date, starts_at, nepali_start FROM calendar_items ORDER BY title`)).toEqual([
            { title: 'Dentist', start_date: '2027-06-16', starts_at: null, nepali_start: null },
            { title: 'Puja', start_date: '2027-06-15', starts_at: null, nepali_start: '2084-03-01' },
            { title: 'Rice', start_date: null, starts_at: '2027-06-15T01:15:00.000Z', nepali_start: '2084-03-01' },
        ]);
        const [correction, ...others] = await rows(`SELECT * FROM nepali_corrections`);
        expect(others).toEqual([]);
        expect(correction).toMatchObject({ confirmed_at: null, confirmed_by: null });
        expect(correction!.changes.moved.map(({ was, now }: any) => [was, now])).toEqual([['2027-06-16', '2027-06-15'], ['2027-06-16', '2027-06-15']]);
        expect(correction!.changes.stayed).toEqual([expect.objectContaining({ day: '2027-06-16', was: '2084-03-01', now: '2084-03-02' })]);
        expect(await rows(`SELECT summary, domain, actor_id FROM history_events WHERE action_type = 'nepali_dates_corrected'`)).toEqual([{ summary: 'Corrected the Nepali calendar for 2084 and 2085', domain: 'calendar', actor_id: null }]);

        // A week later they say the same, and there is nothing more to tell.
        forgetWhatWasAsked();
        expect(await checkNepaliCalendar(database.db, { now: new Date('2027-01-04T06:00:00.000Z'), get: sites(said) })).toEqual([]);
        expect(await rows(`SELECT id FROM nepali_corrections`)).toHaveLength(1);
    });

    it('goes by the committee’s calendar once it is out, and says that it is that', async () => {
        await addEvent('Rent', { start_date: '2027-06-15', end_date: '2027-06-16', nepali_start: '2084-02-32' });
        // Two of the sites still have what the app had. The one that has followed the committee settles it.
        const said = { hamro: {}, rat32: {}, ashesh: { 2084: LENGTHS_2084 }, committees: { 2083: lengthsHeld(2083), 2084: LENGTHS_2084 } };
        expect(await checkNepaliCalendar(database.db, { now: NOW, get: sites(said) })).toEqual([2084]);
        expect(await rows(`SELECT year, month_lengths FROM nepali_years WHERE year = 2084`)).toEqual([{ year: 2084, month_lengths: LENGTHS_2084 }]);
        const [{ changes }] = (await rows(`SELECT changes FROM nepali_corrections`)) as [{ changes: any }];
        expect(changes.settled).toEqual([2084]);
        // Jeth has 31 days, so what was on its 32nd is on Asar 1, which is the same day.
        expect(changes.moved).toEqual([expect.objectContaining({ keeps: '2084-02-32', nepaliNow: '2084-03-01', was: '2027-06-15', now: '2027-06-15' })]);
    });

    it('waits when no site has what the committee published', async () => {
        const said = { hamro: {}, rat32: {}, ashesh: {}, committees: { 2084: LENGTHS_2084 } };
        expect(await checkNepaliCalendar(database.db, { now: NOW, get: sites(said) })).toEqual([]);
        expect(await rows(`SELECT year FROM nepali_years ORDER BY year`)).toEqual([{ year: 2083 }, { year: 2085 }]);
        expect(console.warn).toHaveBeenCalledWith('[nepali-calendar] 2084 is published by the committee, and no other calendar has it so yet');
    });

    it('changes nothing while no two say the same, and asks again the next day', async () => {
        await addEvent('Puja', { start_date: '2027-06-16', end_date: '2027-06-17', nepali_start: '2084-03-01' });
        const said = { hamro: PUBLISHED, ashesh: {} };
        expect(await checkNepaliCalendar(database.db, { now: NOW, get: sites(said) })).toEqual([]);
        expect(await rows(`SELECT year FROM nepali_years`)).toEqual([{ year: 2083 }]);
        expect(await rows(`SELECT start_date FROM calendar_items`)).toEqual([{ start_date: '2027-06-16' }]);
        expect(await rows(`SELECT id FROM nepali_corrections`)).toEqual([]);

        expect(await yearsDue(database.db, new Date(NOW.getTime() + 3_600_000))).toEqual([]);
        expect(await yearsDue(database.db, new Date(NOW.getTime() + 24 * 3_600_000))).toEqual([2084, 2085]);
    });

    it('does not take a year that does not begin where the one before it ends', async () => {
        const published = [{ year: 2085, first: '2028-04-13', lengths: LENGTHS_2085 }];
        expect(await correctNepaliCalendar(database.db, published, NOW)).toEqual([]);
        expect(await rows(`SELECT year FROM nepali_years`)).toEqual([]);
    });

    it('reads the coming year every day once its calendar may be out, and the others every week', async () => {
        await correctNepaliCalendar(database.db, [2083, 2084, 2085].map((year) => ({ year, first: expectedMonths(year)[0]!, lengths: lengthsHeld(year) })), NOW);
        const in_ = (days: number) => new Date(NOW.getTime() + days * 86_400_000);
        expect(await yearsDue(database.db, in_(2))).toEqual([]);
        expect(await yearsDue(database.db, in_(7))).toEqual([2083, 2084, 2085]);

        const magh = new Date('2027-02-01T06:00:00.000Z');
        await database.sql.query(`UPDATE nepali_years SET read_at = $1`, [new Date(magh.getTime() - 86_400_000).toISOString()]);
        expect(await yearsDue(database.db, magh)).toEqual([2084]);
    });

    it('moves the first of a weekday only when that is another day', async () => {
        // Asar begins on Wednesday the 16th, and then on Tuesday the 15th: its first Tuesday is a week sooner, and its first Saturday stays.
        await addEvent('Fast', { start_date: '2027-06-22', end_date: '2027-06-23', nepali_start: '2084-03-tue-1', rrule: 'FREQ=MONTHLY' });
        await addEvent('Walk', { start_date: '2027-06-19', end_date: '2027-06-20', nepali_start: '2084-03-sat-1', rrule: 'FREQ=MONTHLY' });
        await correctNepaliCalendar(database.db, [{ year: 2084, first: FIRST_OF_2084, lengths: LENGTHS_2084 }], NOW);
        expect(await rows(`SELECT title, start_date, nepali_start FROM calendar_items ORDER BY title`)).toEqual([
            { title: 'Fast', start_date: '2027-06-15', nepali_start: '2084-03-tue-1' },
            { title: 'Walk', start_date: '2027-06-19', nepali_start: '2084-03-sat-1' },
        ]);
    });

    it('puts right an event that a device wrote by the calendar it had', async () => {
        await correctNepaliCalendar(database.db, [{ year: 2084, first: FIRST_OF_2084, lengths: LENGTHS_2084 }, { year: 2085, first: '2028-04-13', lengths: LENGTHS_2085 }], NOW);
        await addEvent('Late', { start_date: '2027-06-16', end_date: '2027-06-17', nepali_start: '2084-03-01' });
        await correctNepaliCalendar(database.db, [], NOW);
        expect(await rows(`SELECT start_date, end_date FROM calendar_items`)).toEqual([{ start_date: '2027-06-15', end_date: '2027-06-16' }]);
        expect(await rows(`SELECT id FROM nepali_corrections`)).toHaveLength(1);
    });

    it('changes nothing while changes are paused', async () => {
        await database.sql.exec(`UPDATE installation SET writes_frozen = true`);
        expect(await correctNepaliCalendar(database.db, [{ year: 2084, first: FIRST_OF_2084, lengths: LENGTHS_2084 }], NOW)).toEqual([]);
        expect(await rows(`SELECT year FROM nepali_years`)).toEqual([]);
    });

    it('is worth a word in the health report once it has gone unread for a month', async () => {
        expect(await nepaliCalendarConcern(database.db, NOW)).toBeNull();
        await correctNepaliCalendar(database.db, [{ year: 2083, first: expectedMonths(2083)[0]!, lengths: lengthsHeld(2083) }], NOW);
        expect(await nepaliCalendarConcern(database.db, new Date('2027-01-20T06:00:00.000Z'))).toBeNull();
        expect(await nepaliCalendarConcern(database.db, new Date('2027-02-01T06:00:00.000Z'))).toContain('for 36 days');
    });

    it('takes a Nepali date in one form only', async () => {
        await expect(addEvent('Bad', { start_date: '2027-06-16', end_date: '2027-06-17', nepali_start: '2084-3-1' })).rejects.toThrow();
        for (const wrong of ['2084-13-01', '2084-03-sat', '2084-03-sat-5', '2084-03-xyz-1', '2084-03-33']) await expect(addEvent('Bad', { start_date: '2027-06-16', end_date: '2027-06-17', nepali_start: wrong })).rejects.toThrow();
        for (const right of ['2084-03-32', '2084-03-last', '2084-03-sat-1', '2084-03-sun-last']) await addEvent(right, { start_date: '2027-06-19', end_date: '2027-06-20', nepali_start: right });
    });
});
