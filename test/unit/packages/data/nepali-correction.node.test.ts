import { describe, expect, it } from 'vitest';
import { correctionInWords, correctionNotice, correctionsToShow, leavingIt, plainRule } from '@family-organizer/data';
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
/** One that is on its date before and after. */
const moved = (keeps: string, was: string, now: string) => ({ itemId: 'event', keeps, nepaliWas: keeps, nepaliNow: keeps, was, now });

describe('correcting the Nepali calendar', () => {
    it('names the months that begin on another day, or are of another length', () => {
        const { months } = corrected().changes;
        expect(months.filter(({ year }) => year === 2084).map(({ month }) => month)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 11]);
        expect(months.find(({ year, month }) => year === 2084 && month === 2)).toEqual({ year: 2084, month: 2, was: { first: '2027-06-16', length: 31 }, now: { first: '2027-06-15', length: 32 } });
    });

    it('says nothing changed when the published years are those it had', () => {
        const held = correctionOf([event({ nepaliStart: '2084-03-01', startDate: '2027-06-15', endDate: '2027-06-16' })], PUBLISHED, PUBLISHED, TODAY);
        expect(held).toEqual({ changes: { months: [], settled: [], moved: [], stayed: [] }, updates: [] });
    });

    it('moves an event that keeps to a Nepali date, whole', () => {
        const { changes, updates } = corrected(event({ nepaliStart: '2084-03-01', endDate: '2027-06-19' }));
        expect(updates).toEqual([{ id: 'event', fields: { isAllDay: true, startDate: '2027-06-15', endDate: '2027-06-18' } }]);
        expect(changes.moved).toEqual([moved('2084-03-01', '2027-06-16', '2027-06-15')]);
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
        expect(changes.moved).toEqual([moved('2084-06-01', '2027-09-18', '2027-09-17')]);
        expect(updates).toEqual([
            { id: 'event', fields: { rrule: 'FREQ=MONTHLY;UNTIL=20270917', exdates: ['2027-06-15'] } },
            { id: 'alone', fields: { recurrenceId: '2027-08-17' } },
        ]);
    });

    it('lists the dates of one that goes on every year', () => {
        const yearly = event({ startDate: '2026-06-15', endDate: '2026-06-16', nepaliStart: '2083-03-01', rrule: 'FREQ=YEARLY' });
        const { changes, updates } = corrected(yearly);
        expect(updates).toEqual([]);
        expect(changes.moved).toEqual([moved('2084-03-01', '2027-06-16', '2027-06-15')]);
    });

    it('puts one on the 32nd there, once the month turns out to have one', () => {
        // Asar has 31 days in the app's table, so an event for the 32nd was on Saun 1.
        const asar = event({ startDate: '2027-07-17', endDate: '2027-07-18', nepaliStart: '2084-03-32' });
        expect(corrected(asar).updates).toEqual([{ id: 'event', fields: { isAllDay: true, startDate: '2027-07-16', endDate: '2027-07-17' } }]);
        expect(corrected(asar).changes.moved).toEqual([{ itemId: 'event', keeps: '2084-03-32', nepaliWas: '2084-04-01', nepaliNow: '2084-03-32', was: '2027-07-17', now: '2027-07-16' }]);
    });

    it('puts one on the 32nd of a month that turns out to have 31 on the 1st of the next, and lists it though its day is the same', () => {
        // Jeth has 32 days in the app's table, and 31 as published. The day after the 31st is what it was: June 15.
        const jeth = event({ startDate: '2027-06-15', endDate: '2027-06-16', nepaliStart: '2084-02-32' });
        expect(corrected(jeth).updates).toEqual([]);
        expect(corrected(jeth).changes.moved).toEqual([{ itemId: 'event', keeps: '2084-02-32', nepaliWas: '2084-02-32', nepaliNow: '2084-03-01', was: '2027-06-15', now: '2027-06-15' }]);
    });

    it('keeps one for the last day of the month on that', () => {
        const last = event({ startDate: '2027-06-15', endDate: '2027-06-16', nepaliStart: '2084-02-last' });
        expect(corrected(last).updates).toEqual([{ id: 'event', fields: { isAllDay: true, startDate: '2027-06-14', endDate: '2027-06-15' } }]);
        expect(corrected(last).changes.moved).toEqual([{ itemId: 'event', keeps: '2084-02-last', nepaliWas: '2084-02-32', nepaliNow: '2084-02-31', was: '2027-06-15', now: '2027-06-14' }]);
    });

    it('leaves a Gregorian one that only happened to be on the 32nd where it is, with no more word than any other', () => {
        const { changes, updates } = corrected(event({ startDate: '2027-06-15', endDate: '2027-06-16' }));
        expect([updates, changes.moved]).toEqual([[], []]);
        expect(changes.stayed).toEqual([{ itemId: 'event', day: '2027-06-15', was: '2084-02-32', now: '2084-03-01' }]);
    });

    it('takes along the dates taken out of one on the 32nd of every month', () => {
        // From Jeth 32 on: Asar has 31 days in the app's table and so is on Saun 1, July 17, which was taken out. Jeth and
        // Saun turn out to have 31 days, not 32.
        const monthly = event({ startDate: '2027-06-15', endDate: '2027-06-16', nepaliStart: '2084-02-32', rrule: 'FREQ=MONTHLY;COUNT=3', exdates: ['2027-07-17'] });
        const { changes, updates } = corrected(monthly);
        expect(updates).toEqual([{ id: 'event', fields: { exdates: ['2027-07-16'] } }]);
        expect(changes.moved.map(({ keeps, nepaliNow }) => [keeps, nepaliNow])).toEqual([['2084-02-32', '2084-03-01'], ['2084-04-32', '2084-05-01']]);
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
        expect(correctionOf([late], PUBLISHED, [], TODAY)).toEqual({ changes: { months: [], settled: [], moved: [], stayed: [] }, updates: [{ id: 'event', fields: { isAllDay: true, startDate: '2027-06-15', endDate: '2027-06-16' } }] });
    });

    it('leaves the first year after them where it was', () => {
        const first = { year: 2086, month: 0, date: 1 };
        expect(nepaliCalendarWith(PUBLISHED).fromNepali(first)).toBe(nepaliCalendarWith([]).fromNepali(first));
    });
});

describe('what a corrected calendar changed, in words', () => {
    const held = { id: 'c', foundAt: '2026-12-27T06:00:00.000Z', confirmedBy: null, confirmedAt: null, leftBy: [] };
    it('names the months, the events that moved and those that stayed', () => {
        const { changes } = corrected(event({ id: 'puja', nepaliStart: '2084-03-01' }), event({ id: 'gone', nepaliStart: '2084-03-01' }), event({ id: 'dentist' }));
        const words = correctionInWords({ ...held, ...changes }, [{ id: 'puja', title: 'Puja' }, { id: 'dentist', title: 'Dentist' }], TODAY);
        expect(words).toMatchObject({ years: '2084 and 2085', isConfirmed: false });
        expect(words.because).toBe('Two published Nepali calendars agree on other dates for 2084 and 2085 than the app had, so the app now goes by theirs.');
        expect(words.canChange).toBe('2084 and 2085 are still an estimate until Nepal settles its calendar, usually around February. If it changes again, you will be told.');
        expect(words.months[0]).toEqual({ key: '2084-2', name: 'असार २०८४', was: 'Wed, Jun 16, 2027', now: 'Tue, Jun 15, 2027' });
        expect(words.moved).toEqual([{ itemId: 'puja', title: 'Puja', dates: [expect.objectContaining({ nepali: 'असार १, २०८४', was: 'Wed, Jun 16, 2027', now: 'Tue, Jun 15, 2027', day: '2027-06-15' })] }]);
        expect(words.stayed).toEqual([expect.objectContaining({ title: 'Dentist', on: 'Wed, Jun 16, 2027', was: 'असार १', now: 'असार २' })]);
        expect(correctionNotice([words])).toBe('Nepali dates for 2084 and 2085 were corrected. 1 event moved.');
        expect(correctionNotice([words, { ...words, years: '2086', moved: [] }])).toBe('Nepali dates for 2084, 2085 and 2086 were corrected. 1 event moved.');
        expect(correctionNotice([{ ...words, moved: [] }])).toBe('Nepali dates for 2084 and 2085 were corrected. No events moved.');
    });

    it('names what is now in another month first, and says why', () => {
        const { changes } = corrected(
            event({ id: 'puja', nepaliStart: '2084-03-01' }),
            event({ id: 'rent', startDate: '2027-06-15', endDate: '2027-06-16', nepaliStart: '2084-02-32' }),
            event({ id: 'fair', startDate: '2027-07-17', endDate: '2027-07-18', nepaliStart: '2084-03-32' })
        );
        const words = correctionInWords({ ...held, ...changes }, [{ id: 'puja', title: 'Puja' }, { id: 'rent', title: 'Rent' }, { id: 'fair', title: 'Fair' }], TODAY);
        expect(words.moved.map(({ title }) => title)).toEqual(['Rent', 'Fair', 'Puja']);
        expect(words.moved[0]!.dates[0]).toMatchObject({ nepali: 'जेठ ३२, २०८४', was: 'Tue, Jun 15, 2027', now: 'Tue, Jun 15, 2027', otherMonth: { was: 'जेठ ३२', now: 'असार १', why: 'जेठ २०८४ has only 31 days, so this is now on असार १.' } });
        expect(words.moved[1]!.dates[0]).toMatchObject({ otherMonth: { was: 'साउन १', now: 'असार ३२', why: 'असार २०८४ has 32 days after all, so this is back on असार ३२.' } });
        expect(words.moved[2]!.dates[0]!.otherMonth).toBeNull();
        expect(correctionNotice([words])).toBe('Nepali dates for 2084 and 2085 were corrected. 3 events moved, 2 of them to another month.');
        expect(correctionNotice([{ ...words, moved: words.moved.slice(0, 1) }])).toBe('Nepali dates for 2084 and 2085 were corrected. 1 event moved to another month.');
    });

    it('says so when it is the committee’s own calendar, which will not change', () => {
        const settled = (...years: number[]) => correctionInWords({ ...held, ...correctionOf([], [], PUBLISHED.map((year) => ({ ...year, isSettled: years.includes(year.year) })), TODAY).changes }, [], TODAY);
        expect(settled(2084, 2085)).toMatchObject({ because: expect.stringContaining('Nepal’s calendar committee has published its calendar for 2084 and 2085'), canChange: null });
        expect(settled(2084)).toMatchObject({ because: expect.stringContaining('Two published Nepali calendars'), canChange: expect.stringMatching(/^2085 is still an estimate/) });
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

describe('leaving a corrected calendar to another parent', () => {
    const parent = (id: string) => ({ id, name: id[0]!.toUpperCase() + id.slice(1), role: 'parent' as const });
    const [dana, lee, ash, eli] = [parent('dana'), parent('lee'), parent('ash'), { id: 'eli', name: 'Eli', role: 'child' as const }];
    const left = (...leftBy: string[]) => [{ isConfirmed: false, leftBy }];
    const isShown = (corrections: ReturnType<typeof left>, family: Array<typeof dana | typeof eli>) => family.filter(({ role }) => role === 'parent').map(({ id }) => correctionsToShow(corrections, id, family).length > 0);

    it('takes the notice away for that parent alone', () => {
        expect(isShown(left(), [dana, lee, eli])).toEqual([true, true]);
        expect(isShown(left('dana'), [dana, lee, eli])).toEqual([false, true]);
        expect(isShown([{ isConfirmed: true, leftBy: [] }], [dana, lee, eli])).toEqual([false, false]);
    });

    it('leaves it with nobody once every parent has, so all of them are shown it again', () => {
        expect(isShown(left('dana', 'lee'), [dana, lee, eli])).toEqual([true, true]);
        // The one it was left to is no parent any longer.
        expect(isShown(left('dana'), [dana, eli])).toEqual([true]);
    });

    it('says whom to, and by whom', () => {
        expect(leavingIt(left(), 'dana', [dana, lee, eli])).toEqual({ to: 'Lee', leftTo: null, leftToYou: null });
        expect(leavingIt(left(), 'dana', [dana, lee, ash, eli])).toEqual({ to: 'the other parents', leftTo: null, leftToYou: null });
        expect(leavingIt(left(), 'dana', [dana, eli])).toEqual({ to: null, leftTo: null, leftToYou: null });
        expect(leavingIt(left('dana'), 'dana', [dana, lee, eli])).toEqual({ to: null, leftTo: 'Lee', leftToYou: null });
        expect(leavingIt(left('dana'), 'lee', [dana, lee, eli])).toEqual({ to: null, leftTo: null, leftToYou: 'Dana has seen this and left it to you.' });
        expect(leavingIt(left('dana'), 'lee', [dana, lee, ash])).toEqual({ to: 'Ash', leftTo: null, leftToYou: 'Dana has seen this and left it to the other parents.' });
        expect(leavingIt(left('dana', 'ash'), 'lee', [dana, lee, ash])).toEqual({ to: null, leftTo: null, leftToYou: 'Dana and Ash have seen this and left it to you.' });
    });
});
