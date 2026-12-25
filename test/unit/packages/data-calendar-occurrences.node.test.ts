import { afterEach, describe, expect, it } from 'vitest';
import { comingUp, eventsOn, occurrencesOf, replacedDates } from '../../../packages/data/src/calendar/occurrences';

// The dates of a repeating event, on whatever clock the device and the event keep.

const ORIGINAL_TZ = process.env.TZ;
afterEach(() => {
    process.env.TZ = ORIGINAL_TZ;
});

type Item = Parameters<typeof occurrencesOf>[0];
const ZONES = ['America/Los_Angeles', 'America/Chicago', 'UTC', 'Asia/Kathmandu', 'Pacific/Auckland'];

const timed = (startDate: string, rrule: string | null, more: Partial<Item> = {}): Item => ({
    id: 'lesson',
    isAllDay: false,
    startDate,
    endDate: new Date(new Date(startDate).getTime() + 3_600_000).toISOString(),
    timeZone: 'America/Chicago',
    rrule,
    ...more,
});
const allDay = (startDate: string, endDate: string, rrule: string | null, more: Partial<Item> = {}): Item => ({ id: 'birthday', isAllDay: true, startDate, endDate, timeZone: 'America/Chicago', rrule, ...more });

/** An item's dates over some days of this device's, each with its time on the event's own clock. */
function dates(item: Item, first: string, last: string, others: Item[] = []): string[] {
    const found = occurrencesOf(item, replacedDates([item, ...others]), new Date(`${first}T00:00:00`), new Date(`${last}T23:59:59`));
    if (item.isAllDay) return found.map((date) => date.startDate);
    const clock = new Intl.DateTimeFormat('en-CA', { timeZone: item.timeZone ?? undefined, dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23' });
    return found.map((date) => clock.format(new Date(date.startDate)).replace(', ', ' '));
}

describe.each(ZONES)('on a device in %s', (zone) => {
    it('keeps the time of day of the event when the clocks change', () => {
        process.env.TZ = zone;
        // 4 PM in Chicago, whose clocks go forward on March 14.
        expect(dates(timed('2027-03-04T22:00:00Z', 'FREQ=WEEKLY'), '2027-03-02', '2027-03-28')).toEqual(['2027-03-04 16:00', '2027-03-11 16:00', '2027-03-18 16:00', '2027-03-25 16:00']);
    });

    it('keeps the weekday of the event where it is another day in UTC', () => {
        process.env.TZ = zone;
        // Saturday at 8 PM in Chicago is Sunday in UTC.
        expect(dates(timed('2027-01-03T02:00:00Z', 'FREQ=WEEKLY;BYDAY=SA'), '2027-01-04', '2027-01-18')).toEqual(['2027-01-09 20:00', '2027-01-16 20:00']);
        // The first Friday of the month at 5 AM in Kathmandu is Thursday in UTC.
        expect(dates(timed('2026-12-31T23:15:00Z', 'FREQ=MONTHLY;BYDAY=FR;BYSETPOS=1', { timeZone: 'Asia/Kathmandu' }), '2027-01-03', '2027-03-20')).toEqual(['2027-02-05 05:00', '2027-03-05 05:00']);
    });

    it('keeps an all-day event on its own date', () => {
        process.env.TZ = zone;
        expect(dates(allDay('2020-03-05', '2020-03-06', 'FREQ=YEARLY'), '2027-01-01', '2028-12-31')).toEqual(['2027-03-05', '2028-03-05']);
        expect(dates(allDay('2026-12-07', '2026-12-08', 'FREQ=WEEKLY;BYDAY=MO;UNTIL=20261221'), '2026-12-01', '2027-02-01')).toEqual(['2026-12-07', '2026-12-14', '2026-12-21']);
        expect(dates(allDay('2026-12-07', '2026-12-08', 'FREQ=DAILY;UNTIL=20261209T235959Z'), '2026-12-01', '2027-02-01')).toEqual(['2026-12-07', '2026-12-08', '2026-12-09']);
        expect(dates(allDay('2026-12-07', '2026-12-08', 'RRULE:FREQ=DAILY;INTERVAL=2;COUNT=3'), '2026-12-01', '2027-02-01')).toEqual(['2026-12-07', '2026-12-09', '2026-12-11']);
    });

    it('ends when the rule says', () => {
        process.env.TZ = zone;
        const weekly = (end: string) => dates(timed('2027-03-04T22:00:00Z', `FREQ=WEEKLY;${end}`), '2027-03-01', '2027-06-01');
        expect(weekly('COUNT=2')).toEqual(['2027-03-04 16:00', '2027-03-11 16:00']);
        // Up to the moment of the March 18 lesson, which is 21:00Z once the clocks have gone forward, and one second short of it.
        expect(weekly('UNTIL=20270318T210000Z')).toEqual(['2027-03-04 16:00', '2027-03-11 16:00', '2027-03-18 16:00']);
        expect(weekly('UNTIL=20270318T205959Z')).toEqual(['2027-03-04 16:00', '2027-03-11 16:00']);
        // Through the whole of a day.
        expect(weekly('UNTIL=20270318')).toEqual(['2027-03-04 16:00', '2027-03-11 16:00', '2027-03-18 16:00']);
    });

    it('leaves out dates taken out of it, however they are written, and adds those put in', () => {
        process.env.TZ = zone;
        const weekly = timed('2027-03-04T22:00:00Z', 'FREQ=WEEKLY;COUNT=5', { exdates: ['2027-03-11T16:00:00', '2027-03-18T21:00:00.000Z', '20270325'], rdates: ['2027-03-06T10:30:00', '2027-03-07'] });
        expect(dates(weekly, '2027-03-01', '2027-05-01')).toEqual(['2027-03-04 16:00', '2027-03-06 10:30', '2027-03-07 16:00', '2027-04-01 16:00']);
        expect(dates(allDay('2026-12-07', '2026-12-08', 'FREQ=DAILY;COUNT=4', { exdates: ['2026-12-08'], rdates: ['20261224'] }), '2026-12-01', '2027-01-01')).toEqual(['2026-12-07', '2026-12-09', '2026-12-10', '2026-12-24']);
    });

    it('leaves out a date that has an event of its own', () => {
        process.env.TZ = zone;
        const weekly = timed('2027-03-04T22:00:00Z', 'FREQ=WEEKLY;COUNT=4');
        const moved = (recurrenceId: string, more: Partial<Item> = {}) => timed('2027-03-12T22:00:00Z', null, { id: 'moved', recurringEventId: 'lesson', recurrenceId, ...more });
        const rest = ['2027-03-04 16:00', '2027-03-18 16:00', '2027-03-25 16:00'];
        expect(dates(weekly, '2027-03-01', '2027-05-01', [moved('2027-03-11T16:00:00')])).toEqual(rest);
        expect(dates(weekly, '2027-03-01', '2027-05-01', [moved('2027-03-11T22:00:00.000Z')])).toEqual(rest);
        // Called off by whoever keeps the calendar it came from.
        expect(dates(weekly, '2027-03-01', '2027-05-01', [moved('2027-03-11T16:00:00', { sourceType: 'apple-caldav', sourceSyncStatus: 'cancelled' })])).toEqual(rest);
        // No longer an exception there, so the rule's own date is back.
        expect(dates(weekly, '2027-03-01', '2027-05-01', [moved('2027-03-11T16:00:00', { sourceType: 'apple-caldav', sourceSyncStatus: 'deleted-remote' })])).toHaveLength(4);
    });

    it('is on every day it lasts', () => {
        process.env.TZ = zone;
        const camp = allDay('2026-12-07', '2026-12-10', 'FREQ=WEEKLY');
        expect(eventsOn([camp], '2026-12-16').map((date) => [date.startDate, date.endDate])).toEqual([['2026-12-14', '2026-12-17']]);
        expect(eventsOn([camp], '2026-12-17')).toEqual([]);
    });
});

describe('what is coming up', () => {
    it('has each date through the end of the next month, or the next one after that', () => {
        process.env.TZ = 'America/Chicago';
        const items = [
            timed('2026-01-06T22:00:00Z', 'FREQ=WEEKLY', { id: 'weekly' }),
            allDay('2020-06-05', '2020-06-06', 'FREQ=YEARLY', { id: 'yearly' }),
            allDay('2020-06-05', '2020-06-06', 'FREQ=YEARLY;COUNT=3', { id: 'over' }),
            allDay('2028-02-01', '2028-02-02', null, { id: 'once' }),
            allDay('2026-12-25', '2026-12-26', null, { id: 'yesterday' }),
            allDay('2026-12-27', '2026-12-28', null, { id: 'removed', sourceType: 'apple-caldav', sourceSyncStatus: 'deleted-remote' }),
        ];
        const found = comingUp(items, '2026-12-26');
        expect(found.map((date) => `${date.id} ${date.startDate.slice(0, 10)}`)).toEqual([
            'weekly 2026-12-29',
            'weekly 2027-01-05',
            'weekly 2027-01-12',
            'weekly 2027-01-19',
            'weekly 2027-01-26',
            'yearly 2027-06-05',
            'once 2028-02-01',
        ]);
        expect(new Set(found.map((date) => date.occurrenceKey)).size).toBe(found.length);
    });

    it('takes a time the clocks jump over as the time it would have been', () => {
        // 2:30 AM on March 14 does not happen in Chicago.
        process.env.TZ = 'UTC';
        const found = occurrencesOf(timed('2027-03-13T08:30:00Z', 'FREQ=DAILY;COUNT=3'), new Map(), new Date('2027-03-01'), new Date('2027-04-01'));
        expect(found.map((date) => date.startDate)).toEqual(['2027-03-13T08:30:00.000Z', '2027-03-14T08:30:00.000Z', '2027-03-15T07:30:00.000Z']);
    });

    it('shows an event whose rule cannot be read on its own date', () => {
        expect(occurrencesOf(allDay('2026-12-07', '2026-12-08', 'EVERY SO OFTEN'), new Map(), new Date('2026-12-01'), new Date('2027-01-01')).map((date) => date.startDate)).toEqual(['2026-12-07']);
    });
});
