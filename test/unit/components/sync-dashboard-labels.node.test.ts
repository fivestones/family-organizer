import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CalendarItem } from '@/lib/data';
import { buildCalendarLabel, buildCalendarPreviews, buildRelativeTimeLabel } from '@/components/sync/dashboard/dashboard-utils';

// What the dashboard says an event's day is. One that lasts all day belongs to a date, wherever the device is.

const ORIGINAL_TZ = process.env.TZ;
afterEach(() => {
    process.env.TZ = ORIGINAL_TZ;
    vi.useRealTimers();
});

const allDay = (startDate: string, endDate: string) => ({ id: 'camp', title: 'Camp', isAllDay: true, startDate, endDate, pertainsTo: [] }) as unknown as CalendarItem;

describe('an all-day event', () => {
    for (const zone of ['America/Chicago', 'UTC', 'Asia/Kathmandu']) {
        it(`keeps its own date in ${zone}`, () => {
            process.env.TZ = zone;
            vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 10, 6, 12) });
            const today = buildCalendarLabel(allDay('2026-11-06', '2026-11-07'));
            expect(today).toMatchObject({ day: '2026-11-06', lastDay: '2026-11-06', label: 'Fri, Nov 6 · All day' });
            expect(buildRelativeTimeLabel(today.startsAt, true)).toEqual({ relativeLabel: 'today · all day', dateLabel: 'Fri, Nov 6' });
            const tomorrow = buildCalendarLabel(allDay('2026-11-07', '2026-11-10'));
            expect(tomorrow).toMatchObject({ day: '2026-11-07', lastDay: '2026-11-09', label: 'Sat, Nov 7 to Mon, Nov 9 · All day' });
            // Yesterday's is over.
            expect(buildCalendarPreviews([allDay('2026-11-05', '2026-11-06'), allDay('2026-11-06', '2026-11-07')], new Date('2026-11-06T00:00:00Z')).map((event) => event.timeLabel)).toEqual(['Fri, Nov 6 · All day']);
            expect(buildRelativeTimeLabel(tomorrow.startsAt, true).relativeLabel).toBe('tomorrow · all day');
            expect(buildRelativeTimeLabel(buildCalendarLabel(allDay('2026-11-09', '2026-11-10')).startsAt, true).relativeLabel).toBe('Monday · all day');
        });
    }
});

describe('an event with a time', () => {
    it("is on the day it starts by this device's clock", () => {
        process.env.TZ = 'America/Chicago';
        vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 10, 6, 12) });
        // 9:30 pm on the 6th in Chicago, which is the 7th in UTC.
        const starts = new Date('2026-11-07T03:30:00Z');
        expect(buildRelativeTimeLabel(starts, false).relativeLabel.replace(/\s/g, ' ')).toBe('today at 9:30 PM');
        expect(buildRelativeTimeLabel(starts, false).dateLabel).toBe('Fri, Nov 6');
    });
});

describe('a repeating event', () => {
    const lesson = (more: Partial<CalendarItem> = {}) =>
        ({ id: 'lesson', title: 'Piano', isAllDay: false, startDate: '2026-10-06T21:00:00Z', endDate: '2026-10-06T22:00:00Z', timeZone: 'America/Chicago', rrule: 'FREQ=WEEKLY', rdates: [], exdates: [], pertainsTo: [], ...more }) as unknown as CalendarItem;

    it('is coming up on each of its dates, each a row of its own', () => {
        process.env.TZ = 'America/Chicago';
        vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 10, 6, 12) });
        const rows = buildCalendarPreviews([lesson()], new Date('2026-11-06T00:00:00Z'), null, 3);
        expect(rows.map((row) => row.timeLabel.replace(/\s/g, ' '))).toEqual(['Tue, Nov 10, 4:00 PM', 'Tue, Nov 17, 4:00 PM', 'Tue, Nov 24, 4:00 PM']);
        expect(new Set(rows.map((row) => row.key)).size).toBe(3);
    });
});
