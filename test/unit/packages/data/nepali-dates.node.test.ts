import { afterEach, describe, expect, it } from 'vitest';
import { addDays, canKeepNepali, fromNepaliDay, nepaliDayName, occurrencesOf, readNepali, readTyped, repeatsInWords, toNepaliDay, writeNepali } from '@family-organizer/data';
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

    it('is on the last of a month that is too short for its date, and on the date again after that', () => {
        // Asar 32: in 2083 and 2084 the third month has 32 and 31 days in the app's table.
        const last = event({ startDate: '2026-07-16', endDate: '2026-07-17', nepaliStart: '2083-03-32', rrule: 'FREQ=YEARLY' });
        expect(datesOf(last, '2026-01-01', '2027-12-31').map(([, , nepali]) => nepali)).toEqual(['2083-03-32', '2084-03-31']);
        setNepaliYears([CORRECTED]);
        expect(datesOf(last, '2027-01-01', '2027-12-31')).toEqual([['2027-07-16', '2027-07-17', '2084-03-32']]);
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
    });

    it('ends where the calendar does', () => {
        expect(datesOf(event({ nepaliStart: '2083-03-01', rrule: 'FREQ=YEARLY' }), '2033-01-01', '2100-01-01').map(([, , nepali]) => nepali)).toEqual(['2090-03-01']);
    });
});

describe('words with a Nepali date in them', () => {
    const read = (words: string) => readTyped(words, { today: '2026-12-27', minute: 600 }).dates;
    it('say that it is one', () => {
        for (const words of ['Puja Asar 5', 'Puja 5 Asar 2084', 'पूजा असार ५', 'Puja 2084-03-05', 'Birthday every Asar 5']) expect(read(words)?.isNepali, words).toBe(true);
    });
    it('and those with a Gregorian one do not', () => {
        for (const words of ['Dentist June 5', 'Dentist Friday at 3', 'Dentist 2027-03-05', 'Magh trip on June 5']) expect(read(words)?.isNepali, words).toBeUndefined();
    });
});
