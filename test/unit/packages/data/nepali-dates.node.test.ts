import { afterEach, describe, expect, it } from 'vitest';
import { addDays, canKeepNepali, keepingNepali, keepsOtherwise, keepsToChoices, keepsToHint, keptInWords, nepaliStartAs, fromNepaliDay, nepaliDayName, occurrencesOf, readNepali, readTyped, repeatsInWords, toNepaliDay, writeNepali } from '@family-organizer/data';
import { nepaliCalendarWith, nepaliVersion, onNepaliCorrected, setNepaliYears } from '@family-organizer/data/calendar/nepali';
import { nepaliDatesOf } from '@family-organizer/data/calendar/nepali-repeat';

// Asar 2084 begins on June 16, 2027 in the table the app comes with, and on June 15 in these lengths.
const CORRECTED = { year: 2084, lengths: [31, 31, 32, 31, 31, 30, 30, 30, 29, 30, 30, 30] };
afterEach(() => setNepaliYears([]));

describe('a corrected Nepali calendar', () => {
    it('is what every date is read by, and says that it changed', () => {
        const heard: number[] = [];
        const stop = onNepaliCorrected(() => heard.push(nepaliVersion()));
        const before = nepaliVersion();
        expect(fromNepaliDay({ year: 2084, month: 2, date: 1 })).toBe('2027-06-16');

        setNepaliYears([CORRECTED]);
        expect(fromNepaliDay({ year: 2084, month: 2, date: 1 })).toBe('2027-06-15');
        expect(toNepaliDay('2027-06-15')).toEqual({ year: 2084, month: 2, date: 1 });
        setNepaliYears([{ ...CORRECTED }]);
        stop();
        expect(heard).toEqual([before + 1]);
    });

    it('goes on from a year that has turned out a day shorter', () => {
        const [expected, corrected] = [nepaliCalendarWith([]), nepaliCalendarWith([CORRECTED])];
        const first = { year: 2085, month: 0, date: 1 };
        expect([expected.fromNepali(first), corrected.fromNepali(first)]).toEqual(['2028-04-14', '2028-04-13']);
    });

    it('puts a date its month is too short for on the last of the month', () => {
        const calendar = nepaliCalendarWith([CORRECTED]);
        expect(calendar.fromNepali({ year: 2084, month: 1, date: 32 })).toBeNull();
        expect(calendar.nearest({ year: 2084, month: 1, date: 32 })).toBe(addDays(calendar.fromNepali({ year: 2084, month: 2, date: 1 })!, -1));
    });
});

describe('a Nepali date as an event keeps it', () => {
    it('is written by its month’s number and read back', () => {
        expect(writeNepali({ year: 2084, month: 2, date: 1 })).toBe('2084-03-01');
        expect(readNepali('2084-03-01')).toEqual({ year: 2084, month: 2, date: 1 });
        expect([readNepali('2084-13-01'), readNepali('2084-03-33'), readNepali('soon'), readNepali(null)]).toEqual([null, null, null, null]);
        expect(writeNepali({ year: 2084, month: 2, date: 'last' })).toBe('2084-03-last');
        expect(readNepali('2084-03-last')).toEqual({ year: 2084, month: 2, date: 'last' });
        expect(nepaliDayName({ year: 2084, month: 2, date: 'last' })).toBe('Last day of असार');
        expect(nepaliDayName({ year: 2084, month: 2, date: 12 }, { withYear: true })).toBe('असार १२, २०८४');
    });

    it('can be kept by an event that is on once, or every month or year', () => {
        expect([null, 'FREQ=YEARLY', 'FREQ=MONTHLY;INTERVAL=3;UNTIL=20300101'].map(canKeepNepali)).toEqual([true, true, true]);
        expect(['FREQ=WEEKLY;BYDAY=TU', 'FREQ=DAILY', 'FREQ=MONTHLY;BYDAY=2WE', 'FREQ=YEARLY;BYMONTH=3'].map(canKeepNepali)).toEqual([false, false, false, false]);
    });
});

const event = (fields: Record<string, unknown>) => ({ id: 'event', isAllDay: true, startDate: '2026-06-15', endDate: '2026-06-16', timeZone: null, rrule: null, ...fields });
const datesOf = (item: any, from: string, to: string) => occurrencesOf(item, new Map(), new Date(`${from}T00:00:00`), new Date(`${to}T23:59:59`)).map(({ startDate, endDate, nepaliStart }: any) => [startDate, endDate, nepaliStart]);

describe('an event that keeps to a Nepali date', () => {
    it('is on that date every year, whichever day that is', () => {
        const yearly = event({ nepaliStart: '2083-03-01', rrule: 'FREQ=YEARLY' });
        expect(datesOf(yearly, '2026-01-01', '2029-12-31')).toEqual([
            ['2026-06-15', '2026-06-16', '2083-03-01'],
            ['2027-06-16', '2027-06-17', '2084-03-01'],
            ['2028-06-15', '2028-06-16', '2085-03-01'],
            ['2029-06-15', '2029-06-16', '2086-03-01'],
        ]);
        setNepaliYears([CORRECTED]);
        expect(datesOf(yearly, '2027-01-01', '2027-12-31')).toEqual([['2027-06-15', '2027-06-16', '2084-03-01']]);
    });

    it('is on the 1st of the next month when its own is too short for its date', () => {
        // Asar 32: in 2083 and 2084 the third month has 32 and 31 days in the app's table. Saun begins on July 17.
        const late = event({ startDate: '2026-07-16', endDate: '2026-07-17', nepaliStart: '2083-03-32', rrule: 'FREQ=YEARLY' });
        expect(datesOf(late, '2026-01-01', '2027-12-31')).toEqual([['2026-07-16', '2026-07-17', '2083-03-32'], ['2027-07-17', '2027-07-18', '2084-03-32']]);
        expect(toNepaliDay('2027-07-17')).toEqual({ year: 2084, month: 3, date: 1 });
        setNepaliYears([CORRECTED]);
        expect(datesOf(late, '2027-01-01', '2027-12-31')).toEqual([['2027-07-16', '2027-07-17', '2084-03-32']]);
    });

    it('is on the last day of its month, when it keeps to that, however many days there are', () => {
        const last = event({ startDate: '2026-07-16', endDate: '2026-07-17', nepaliStart: '2083-03-last', rrule: 'FREQ=MONTHLY;COUNT=4' });
        const dates = datesOf(last, '2026-01-01', '2027-12-31');
        expect(dates.map(([, , nepali]) => nepali)).toEqual(['2083-03-last', '2083-04-last', '2083-05-last', '2083-06-last']);
        // Asar has 32 days that year and the three after it 31 each.
        expect(dates.map(([start]) => toNepaliDay(start)?.date)).toEqual([32, 31, 31, 31]);
        for (const [start] of dates) expect(toNepaliDay(addDays(start, 1))?.date).toBe(1);
    });

    it('is on the 1st of a year, when Chait is too short for its date', () => {
        // Chait has 30 days in 2083, so what is on its 31st is on Baisakh 1, 2084.
        const chait = event({ startDate: '2027-04-14', endDate: '2027-04-15', nepaliStart: '2083-12-31' });
        expect(occurrencesOf(chait as any, new Map(), new Date('2027-04-01'), new Date('2027-05-01'))).toHaveLength(1);
        expect(nepaliCalendarWith([]).keeping({ year: 2083, month: 11, date: 31 })).toBe('2027-04-14');
    });

    it('is on it every so many months, as often as it says, and not on one that was taken out', () => {
        const rent = event({ startDate: '2027-01-15', endDate: '2027-01-16', nepaliStart: '2083-10-01', rrule: 'FREQ=MONTHLY;COUNT=4', exdates: ['2027-02-13'] });
        expect(datesOf(rent, '2027-01-01', '2028-01-01').map(([, , nepali]) => nepali)).toEqual(['2083-10-01', '2083-12-01', '2084-01-01']);
        const until = event({ startDate: '2027-01-15', endDate: '2027-01-16', nepaliStart: '2083-10-01', rrule: 'FREQ=MONTHLY;INTERVAL=2;UNTIL=20270414' });
        expect(datesOf(until, '2027-01-01', '2028-01-01').map(([, , nepali]) => nepali)).toEqual(['2083-10-01', '2083-12-01']);
    });

    it('keeps its time of day', () => {
        const puja = { id: 'event', isAllDay: false, startDate: '2026-06-15T01:15:00.000Z', endDate: '2026-06-15T02:15:00.000Z', timeZone: 'Asia/Kathmandu', nepaliStart: '2083-03-01', rrule: 'FREQ=YEARLY' };
        expect(datesOf(puja, '2027-01-01', '2027-12-31')).toEqual([['2027-06-16T01:15:00.000Z', '2027-06-16T02:15:00.000Z', '2084-03-01']]);
    });

    it('says which of all its dates each one is', () => {
        expect(nepaliDatesOf({ year: 2083, month: 2, date: 1 }, { months: 12 }, nepaliCalendarWith([]), '2027-01-01', '2028-12-31')).toEqual([
            { index: 1, day: '2027-06-16' },
            { index: 2, day: '2028-06-15' },
        ]);
    });

    it('is put in words by that date', () => {
        const words = (fields: Record<string, unknown>) => repeatsInWords(event({ nepaliStart: '2083-03-01', ...fields }) as any);
        expect(words({ rrule: 'FREQ=YEARLY' })).toBe('Every year on असार १');
        expect(words({ rrule: 'FREQ=MONTHLY;INTERVAL=2;UNTIL=20270901' })).toBe('Every 2 Nepali months on the 1st, until August 18, 2027');
        expect(words({ rrule: 'FREQ=WEEKLY;BYDAY=MO' })).toBe('Every week on Monday');
        expect(words({ rrule: 'FREQ=YEARLY', nepaliStart: null })).toBe('Every year');
        expect(words({ rrule: 'FREQ=YEARLY', nepaliStart: '2083-03-last' })).toBe('Every year on the last day of असार');
        expect(words({ rrule: 'FREQ=MONTHLY', nepaliStart: '2083-03-last' })).toBe('Every Nepali month on the last day');
    });

    it('ends where the calendar does', () => {
        expect(datesOf(event({ nepaliStart: '2083-03-01', rrule: 'FREQ=YEARLY' }), '2033-01-01', '2100-01-01').map(([, , nepali]) => nepali)).toEqual(['2090-03-01']);
    });
});

describe('words with a Nepali date in them', () => {
    const read = (words: string) => readTyped(words, { today: '2026-12-27', minute: 600 }).dates;
    it('say that it is one', () => {
        for (const words of ['Puja Asar 5', 'Puja 5 Asar 2084', 'पूजा असार ५', 'Puja 2084-03-05', 'Birthday every Asar 5']) expect(read(words)?.keeps, words).toBe('nepali');
    });
    it('and those with a Gregorian one do not', () => {
        for (const words of ['Dentist June 5', 'Dentist Friday at 3', 'Dentist 2027-03-05', 'Magh trip on June 5']) expect(read(words)?.keeps, words).toBeUndefined();
    });
    it('say that it is the last of a month', () => {
        for (const words of ['Rent last day of Asar', 'Rent on the last day of असार', 'Rent every last day of Asar 2084', 'Rent last day of every Nepali month']) expect(read(words)?.keeps, words).toBe('nepaliLast');
        expect(read('Rent last day of June')).toMatchObject({ startDate: '2027-06-30' });
        expect(read('Rent last day of June')?.keeps).toBeUndefined();
    });
    it('say on which day of every Nepali month', () => {
        const all = (words: string) => {
            const { title, dates, rrule } = readTyped(words, { today: '2026-12-27', minute: 600 });
            return [title, dates?.startDate, dates?.keeps, rrule];
        };
        // December 27 is Poush 12. Poush ends on January 14.
        expect(all('Rent on the 1st of every Nepali month')).toEqual(['Rent', '2027-01-15', 'nepali', 'FREQ=MONTHLY']);
        expect(all('Rent every Nepali month on the 15th')).toEqual(['Rent', '2026-12-30', 'nepali', 'FREQ=MONTHLY']);
        expect(all('Rent last day of every other Nepali month')).toEqual(['Rent', '2027-01-14', 'nepaliLast', 'FREQ=MONTHLY;INTERVAL=2']);
        expect(all('Rent every last day of Asar')).toEqual(['Rent', '2027-07-16', 'nepaliLast', 'FREQ=YEARLY']);
        expect(all('Rent on the 1st of every month')).toEqual(['Rent', '2027-01-01', undefined, 'FREQ=MONTHLY;BYMONTHDAY=1']);
    });
});

describe('an event on a weekday of the Nepali month', () => {
    // Magh 2083 begins on Friday, January 15, 2027, and Falgun on Saturday, February 13.
    const walk = event({ startDate: '2027-01-16', endDate: '2027-01-17', nepaliStart: '2083-10-sat-1', rrule: 'FREQ=MONTHLY' });
    const all = (fields: Record<string, unknown> = {}, to = '2027-06-30') => datesOf({ ...walk, ...fields } as any, '2027-01-01', to).map(([start]) => start);

    it('is written, read and named', () => {
        for (const written of ['2083-10-sat-1', '2083-10-sun-4', '2083-10-fri-last']) expect(writeNepali(readNepali(written)!)).toBe(written);
        for (const wrong of ['2083-10-sat-5', '2083-10-sat', '2083-10-xyz-1', '2083-13-sat-1']) expect(readNepali(wrong), wrong).toBeNull();
        expect(nepaliDayName(readNepali('2083-10-sat-1')!)).toBe('First Saturday of माघ');
        expect(nepaliDayName(readNepali('2083-10-fri-last')!, { withYear: true })).toBe('Last Friday of माघ २०८३');
    });

    it('is on it in every month', () => {
        const days = all();
        expect(days.slice(0, 3)).toEqual(['2027-01-16', '2027-02-13', '2027-03-20']);
        for (const day of days) expect([new Date(`${day}T00:00:00Z`).getUTCDay(), toNepaliDay(day)!.date <= 7], day).toEqual([6, true]);
        const last = all({ startDate: '2027-02-12', endDate: '2027-02-13', nepaliStart: '2083-10-fri-last' });
        for (const day of last) expect([new Date(`${day}T00:00:00Z`).getUTCDay(), toNepaliDay(addDays(day, 7))!.month === toNepaliDay(day)!.month], day).toEqual([5, false]);
        expect(all({ rrule: 'FREQ=YEARLY' }, '2029-12-31')).toHaveLength(3);
    });

    it('is put in words', () => {
        const words = (fields: Record<string, unknown> = {}) => repeatsInWords({ ...walk, ...fields } as any);
        expect(words()).toBe('Every Nepali month on the first Saturday');
        expect(words({ rrule: 'FREQ=MONTHLY;INTERVAL=2', nepaliStart: '2083-10-sat-last' })).toBe('Every 2 Nepali months on the last Saturday');
        expect(words({ rrule: 'FREQ=YEARLY' })).toBe('Every year on the first Saturday of माघ');
    });

    it('is a choice for an event that repeats by the month or the year', () => {
        const names = (rrule: string | null, day: string) => keepsToChoices(day, keepingNepali(rrule, day)!).map(({ name }) => name);
        expect(names('FREQ=MONTHLY', '2027-01-16')).toEqual(['Jan 16', 'माघ २', 'First Saturday of माघ']);
        expect(names(null, '2027-01-16')).toEqual(['Jan 16', 'माघ २']);
        // It is the 29th, so its fifth Friday, which not every month has.
        expect(names('FREQ=YEARLY', '2027-02-12')).toEqual(['Feb 12', 'माघ २९', 'Last day of माघ', 'Last Friday of माघ']);
        // One that goes by the weekday already goes by it there too.
        expect(names('FREQ=MONTHLY;BYDAY=3SA', '2027-01-16')).toEqual(['Third Saturday of January', 'First Saturday of माघ']);
        expect(keepingNepali('FREQ=MONTHLY;BYDAY=3SA', '2027-01-16')!.rrule).toBe('FREQ=MONTHLY');
        expect(keepingNepali('FREQ=MONTHLY;BYDAY=3SA', '2027-01-15')).toBeNull();
        expect(keepingNepali('FREQ=WEEKLY;BYDAY=SA', '2027-01-16')).toBeNull();
    });

    it('stays one, whichever of the days it is moved to', () => {
        const as = (keeps: 'nepaliWeekday' | 'nepaliLastWeekday', day: string) => nepaliStartAs(keeps, keepingNepali('FREQ=MONTHLY', day));
        expect(as('nepaliWeekday', '2027-01-23')).toBe('2083-10-sat-2');
        expect(as('nepaliWeekday', '2027-02-12')).toBe('2083-10-fri-last');
        expect(as('nepaliLastWeekday', '2027-01-23')).toBe('2083-10-sat-2');
        // Once it is on only once, it keeps to the date.
        expect(nepaliStartAs('nepaliWeekday', keepingNepali(null, '2027-01-16'))).toBe('2083-10-02');
        expect(keepsToHint('2083-10-sat-1')).toBe('It is on the first Saturday of the Nepali month.');
        expect(keptInWords('2083-10-sat-1', '2027-01-16')).toEqual({ name: 'First Saturday of माघ २०८३', note: null });
    });

    it('goes to where that is once the calendar is corrected', () => {
        const yearly = event({ startDate: '2026-06-20', endDate: '2026-06-21', nepaliStart: '2083-03-sat-1', rrule: 'FREQ=YEARLY' });
        const before = datesOf(yearly, '2027-01-01', '2027-12-31');
        setNepaliYears([CORRECTED]);
        for (const [start] of [...before, ...datesOf(yearly, '2027-01-01', '2027-12-31')]) expect(new Date(`${start}T00:00:00Z`).getUTCDay()).toBe(6);
        expect(toNepaliDay(datesOf(yearly, '2027-01-01', '2027-12-31')[0]![0])!.date).toBeLessThanOrEqual(7);
    });
});

describe('what a form says of the date an event keeps to', () => {
    it('offers the last day of the month where it is that', () => {
        const keeping = keepingNepali(null, '2026-07-16')!;
        expect(keeping).toEqual({ rrule: null, ways: { nepali: '2083-03-32', nepaliLast: '2083-03-last' }, place: null });
        expect(keepsToChoices('2026-07-16', keeping).map(({ name }) => name)).toEqual(['Jul 16', 'असार ३२', 'Last day of असार']);
        expect(keepsToChoices('2026-07-15', keepingNepali(null, '2026-07-15')!)).toHaveLength(2);
        expect([nepaliStartAs('gregorian', keeping), nepaliStartAs('nepali', keeping), nepaliStartAs('nepaliLast', keeping)]).toEqual([null, '2083-03-32', '2083-03-last']);
        // Moved off the last day, it keeps to the date it is on.
        expect(nepaliStartAs('nepaliLast', keepingNepali(null, '2026-07-15'))).toBe('2083-03-31');
    });
    it('goes by the date it has, and not the day it was put on', () => {
        expect(keepingNepali('FREQ=YEARLY', '2027-07-17', '2084-03-32')?.ways.nepali).toBe('2084-03-32');
        expect(keepingNepali(null, '2026-07-16', '2083-03-last')).toEqual({ rrule: null, ways: { nepali: '2083-03-32', nepaliLast: '2083-03-last' }, place: null });
    });
    it('says what that comes to', () => {
        expect(keepsToHint(null)).toBeNull();
        expect(keepsToHint('2084-03-01')).toBe('If Nepal’s calendar turns out different, this moves with it.');
        expect(keepsToHint('2084-03-32')).toBe('If Nepal’s calendar turns out different, this moves with it. In a month without a 32nd, it is on the 1st of the next.');
        expect(keepsToHint('2084-03-last')).toBe('It is on the last day of the month, however many days that has.');
        expect(keptInWords('2083-03-32', '2026-07-16')).toEqual({ name: 'असार ३२, २०८३', note: null });
        expect(keptInWords('2084-03-32', '2027-07-17')).toEqual({ name: 'असार ३२, २०८४', note: 'असार has 31 days in २०८४, so it is on साउन १.' });
    });
    it('knows another kind of date from the same one moved', () => {
        expect(keepsOtherwise('2083-03-32', '2083-03-last', false)).toBe(true);
        expect(keepsOtherwise('2083-03-last', '2083-03-31', true)).toBe(false);
        expect(keepsOtherwise('2083-03-last', null, true)).toBe(true);
        expect(keepsOtherwise(null, null, false)).toBe(false);
    });
});
