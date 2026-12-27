import { describe, expect, it } from 'vitest';
import { correctionInWords, correctionNotice, plainRule } from '@family-organizer/data';
import { nepaliCalendarWith } from '@family-organizer/data/calendar/nepali';
import { correctionOf, type DatedEvent } from '@family-organizer/data/calendar/nepali-correction';

// The app comes with 2084 and 2085 as 31 32 31 32 31 30 30 30 29 29 30 31 and 30 32 31 32 31 30 30 30 29 30 29 31.
// These are the two as they were found published: Asar, and Bhadau to Magh, begin a day sooner.
const PUBLISHED = [
    { year: 2084, lengths: [31, 31, 32, 31, 31, 30, 30, 30, 29, 30, 30, 30] },
    { year: 2085, lengths: [31, 32, 31, 32, 30, 31, 30, 30, 29, 30, 30, 30] },
];
const TODAY = '2026-12-27';
const event = (fields: Partial<DatedEvent>): DatedEvent => ({
    id: 'event', isAllDay: true, startDate: '2027-06-16', endDate: '2027-06-17', timeZone: null, nepaliStart: null, rrule: null, rdates: [], exdates: [], xProps: null,
    recurringEventId: null, recurrenceId: null, status: 'confirmed', sourceType: null, sourceSyncStatus: null, ...fields,
});
const corrected = (...events: DatedEvent[]) => correctionOf(events, [], PUBLISHED, TODAY);

describe('correcting the Nepali calendar', () => {
    it('names the months that begin on another day, or are of another length', () => {
        const { months } = corrected().changes;
        expect(months.filter(({ year }) => year === 2084).map(({ month }) => month)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 11]);
        expect(months.find(({ year, month }) => year === 2084 && month === 2)).toEqual({ year: 2084, month: 2, was: { first: '2027-06-16', length: 31 }, now: { first: '2027-06-15', length: 32 } });
    });

    it('says nothing changed when the published years are those it had', () => {
        const held = correctionOf([event({ nepaliStart: '2084-03-01', startDate: '2027-06-15', endDate: '2027-06-16' })], PUBLISHED, PUBLISHED, TODAY);
        expect(held).toEqual({ changes: { months: [], moved: [], stayed: [] }, updates: [] });
    });

    it('moves an event that keeps to a Nepali date, whole', () => {
        const { changes, updates } = corrected(event({ nepaliStart: '2084-03-01', endDate: '2027-06-19' }));
        expect(updates).toEqual([{ id: 'event', fields: { isAllDay: true, startDate: '2027-06-15', endDate: '2027-06-18' } }]);
        expect(changes.moved).toEqual([{ itemId: 'event', nepali: '2084-03-01', was: '2027-06-16', now: '2027-06-15' }]);
        expect(changes.stayed).toEqual([]);
    });

    it('moves one with a time to the same time of the other day', () => {
        const { updates } = corrected(event({ isAllDay: false, startDate: '2027-06-16T01:15:00.000Z', endDate: '2027-06-16T03:15:00.000Z', timeZone: 'Asia/Kathmandu', nepaliStart: '2084-03-01' }));
        expect(updates[0]?.fields).toEqual({ isAllDay: false, startDate: '2027-06-15T01:15:00.000Z', endDate: '2027-06-15T03:15:00.000Z' });
    });

    it('lists each date of a repeating one that moves, and takes what is written about its dates along', () => {
        const rent = event({ startDate: '2027-04-14', endDate: '2027-04-15', nepaliStart: '2084-01-01', rrule: 'FREQ=MONTHLY;UNTIL=20270918', exdates: ['2027-06-16'] });
        const alone = event({ id: 'alone', startDate: '2027-08-20', endDate: '2027-08-21', recurringEventId: 'event', recurrenceId: '2027-08-18' });
        const { changes, updates } = corrected(rent, alone);
        // Asar's was taken out, and Bhadau's has a row of its own: only Asoj's is left to move.
        expect(changes.moved).toEqual([{ itemId: 'event', nepali: '2084-06-01', was: '2027-09-18', now: '2027-09-17' }]);
        expect(updates).toEqual([
            { id: 'event', fields: { rrule: 'FREQ=MONTHLY;UNTIL=20270917', exdates: ['2027-06-15'] } },
            { id: 'alone', fields: { recurrenceId: '2027-08-17' } },
        ]);
    });

    it('lists the dates of one that goes on every year', () => {
        const yearly = event({ startDate: '2026-06-15', endDate: '2026-06-16', nepaliStart: '2083-03-01', rrule: 'FREQ=YEARLY' });
        const { changes, updates } = corrected(yearly);
        expect(updates).toEqual([]);
        expect(changes.moved).toEqual([{ itemId: 'event', nepali: '2084-03-01', was: '2027-06-16', now: '2027-06-15' }]);
    });

    it('puts one on the 32nd there, once the month turns out to have one', () => {
        // Asar has 31 days in the app's table, so an event for the 32nd was on the 31st.
        const last = event({ startDate: '2027-07-16', endDate: '2027-07-17', nepaliStart: '2084-03-32' });
        expect(corrected(last)).toMatchObject({ updates: [], changes: { moved: [] } });
        // Jeth has 32 there, and 31 as published.
        const jeth = event({ startDate: '2027-06-15', endDate: '2027-06-16', nepaliStart: '2084-02-32' });
        expect(corrected(jeth).changes.moved).toEqual([{ itemId: 'event', nepali: '2084-02-31', was: '2027-06-15', now: '2027-06-14' }]);
    });

    it('names the events that stay, and what their date is called now', () => {
        const birthday = event({ id: 'birthday', startDate: '2015-06-20', endDate: '2015-06-21', rrule: 'FREQ=YEARLY' });
        const lesson = event({ id: 'lesson', startDate: '2027-06-16', rrule: 'FREQ=WEEKLY' });
        const calledOff = event({ id: 'called-off', status: 'cancelled' });
        const elsewhere = event({ id: 'elsewhere', startDate: '2027-05-01', endDate: '2027-05-02' });
        const { changes, updates } = corrected(birthday, lesson, calledOff, elsewhere, event({}));
        expect(updates).toEqual([]);
        expect(changes.stayed).toEqual([
            { itemId: 'event', day: '2027-06-16', was: '2084-03-01', now: '2084-03-02' },
            { itemId: 'birthday', day: '2027-06-20', was: '2084-03-05', now: '2084-03-06' },
        ]);
    });

    it('puts right an event written by a device that had not heard, with no year to read', () => {
        const late = event({ nepaliStart: '2084-03-01' });
        expect(correctionOf([late], PUBLISHED, [], TODAY)).toEqual({ changes: { months: [], moved: [], stayed: [] }, updates: [{ id: 'event', fields: { isAllDay: true, startDate: '2027-06-15', endDate: '2027-06-16' } }] });
    });

    it('leaves the first year after them where it was', () => {
        const first = { year: 2086, month: 0, date: 1 };
        expect(nepaliCalendarWith(PUBLISHED).fromNepali(first)).toBe(nepaliCalendarWith([]).fromNepali(first));
    });
});

describe('what a corrected calendar changed, in words', () => {
    const held = { id: 'c', foundAt: '2026-12-27T06:00:00.000Z', confirmedBy: null, confirmedAt: null };
    it('names the months, the events that moved and those that stayed', () => {
        const { changes } = corrected(event({ id: 'puja', nepaliStart: '2084-03-01' }), event({ id: 'gone', nepaliStart: '2084-03-01' }), event({ id: 'dentist' }));
        const words = correctionInWords({ ...held, ...changes }, [{ id: 'puja', title: 'Puja' }, { id: 'dentist', title: 'Dentist' }], TODAY);
        expect(words).toMatchObject({ years: '2084 and 2085', isEstimate: true, isConfirmed: false });
        expect(words.months[0]).toEqual({ key: '2084-2', name: 'असार २०८४', was: 'Wed, Jun 16, 2027', now: 'Tue, Jun 15, 2027' });
        expect(words.moved).toEqual([{ itemId: 'puja', title: 'Puja', dates: [expect.objectContaining({ nepali: 'असार १, २०८४', was: 'Wed, Jun 16, 2027', now: 'Tue, Jun 15, 2027', day: '2027-06-15' })] }]);
        expect(words.stayed).toEqual([expect.objectContaining({ title: 'Dentist', on: 'Wed, Jun 16, 2027', was: 'असार १', now: 'असार २' })]);
        expect(correctionNotice([words])).toBe('Nepali dates for 2084 and 2085 were corrected. 1 event moved.');
        expect(correctionNotice([words, { ...words, years: '2086', moved: [] }])).toBe('Nepali dates for 2084, 2085 and 2086 were corrected. 1 event moved.');
        expect(correctionNotice([{ ...words, moved: [] }])).toBe('Nepali dates for 2084 and 2085 were corrected. No events moved.');
    });
});

describe('a rule that only says again what the event’s day does', () => {
    it('is the plain one', () => {
        expect(plainRule('FREQ=MONTHLY;BYMONTHDAY=15;COUNT=3', '2027-06-15')).toBe('FREQ=MONTHLY;COUNT=3');
        expect(plainRule('FREQ=YEARLY;BYMONTH=6;BYMONTHDAY=15', '2027-06-15')).toBe('FREQ=YEARLY');
        expect(plainRule('FREQ=YEARLY;BYMONTH=6;BYDAY=2WE', '2027-06-15')).toBe('FREQ=YEARLY;BYMONTH=6;BYDAY=2WE');
        expect(plainRule('FREQ=MONTHLY;BYMONTHDAY=1', '2027-06-15')).toBe('FREQ=MONTHLY;BYMONTHDAY=1');
        expect(plainRule('FREQ=WEEKLY;BYDAY=TU', '2027-06-15')).toBe('FREQ=WEEKLY;BYDAY=TU');
    });
});
