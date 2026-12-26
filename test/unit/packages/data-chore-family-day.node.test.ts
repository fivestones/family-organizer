import { afterEach, describe, expect, it } from 'vitest';
import {
    addDays,
    allowancePeriodDetails,
    allowanceWindows,
    assigneesOn,
    dateToDay,
    dayName,
    daysBetween,
    daySpanName,
    dayToDate,
    familyDay,
    isDay,
    isTimeZone,
    momentDayName,
    momentName,
    monthDayName,
    monthName,
    occurrencesBetween,
    wallClock,
    weekdayName,
    weekdayOf,
} from '@family-organizer/data';
import { getDefaultScheduleSettings } from '@family-organizer/shared-core';
import { aChore } from '../../utils/chores';

// The family's calendar on PowerSync: day keys, today in the household's zone, and the chore and payday decisions
// made on them. The device's own zone is changed under each case, because the walkthroughs found days lost or moved
// west of UTC and east of it, where the same code had passed in UTC.

const ORIGINAL_TZ = process.env.TZ;
afterEach(() => {
    process.env.TZ = ORIGINAL_TZ;
});

/** Runs a case with the device's clock in a zone. */
function onDeviceIn<T>(zone: string, run: () => T): T {
    process.env.TZ = zone;
    return run();
}

const schedule = (dayBoundaryTime = '03:00') => ({ ...getDefaultScheduleSettings(), dayBoundaryTime });
const ZONES = ['America/Chicago', 'Europe/London', 'Asia/Kathmandu', 'UTC', 'Pacific/Auckland'];

describe('a day key', () => {
    it('steps one civil day at a time through both clock changes, in every zone', () => {
        for (const zone of ZONES) {
            onDeviceIn(zone, () => {
                const days = Array.from({ length: 5 }, (_, index) => addDays('2026-10-30', index));
                expect(days).toEqual(['2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02', '2026-11-03']);
                expect(addDays('2026-03-09', -2)).toBe('2026-03-07');
                expect(addDays('2026-03-28', 2)).toBe('2026-03-30');
                expect(daysBetween('2026-11-01', '2026-11-08')).toBe(7);
            });
        }
    });

    it('is written as its own date, never the evening before', () => {
        for (const zone of ZONES) {
            onDeviceIn(zone, () => {
                expect(dayName('2026-11-01', 'short', { today: '2026-11-08', locale: 'en-US' })).toBe('Sun, Nov 1');
                expect(weekdayName('2026-11-01', 'full', 'en-US')).toBe('Sunday');
                expect(weekdayName('2026-11-01', 'short', 'en-US')).toBe('Sun');
                expect(monthDayName('2026-11-01', 'en-US')).toBe('Nov 1');
                expect(monthName('2026-11-01', 'full', 'en-US')).toBe('November 2026');
                expect(monthName('2026-11-01', 'short', 'en-US')).toBe('Nov');
                expect(weekdayOf('2026-11-07')).toBe(6);
                expect(dateToDay(dayToDate('2026-11-01'))).toBe('2026-11-01');
            });
        }
    });

    it('is only a real calendar date', () => {
        expect(isDay('2026-11-01')).toBe(true);
        expect(isDay('2026-02-30')).toBe(false);
        expect(isDay('2026-11-1')).toBe(false);
        expect(isDay(null)).toBe(false);
    });
});

describe("a day's name", () => {
    const us = { today: '2027-03-01', locale: 'en-US' };

    it('spells the day out where there is room, and is short where space is tight', () => {
        for (const zone of ZONES) {
            onDeviceIn(zone, () => {
                expect(dayName('2027-03-01', 'full', us)).toBe('Monday, March 1');
                expect(dayName('2027-03-01', 'short', us)).toBe('Mon, Mar 1');
            });
        }
    });

    it("says the year only when it is not the family's current one", () => {
        expect(dayName('2026-12-31', 'full', us)).toBe('Thursday, December 31, 2026');
        expect(dayName('2028-01-01', 'short', us)).toBe('Sat, Jan 1, 2028');
        // On New Year's Eve in Chicago it is already January in Kathmandu. The family's own year decides.
        onDeviceIn('Asia/Kathmandu', () => {
            expect(dayName('2026-12-31', 'short', { today: '2026-12-31', locale: 'en-US' })).toBe('Thu, Dec 31');
            expect(dayName('2027-01-01', 'short', { today: '2026-12-31', locale: 'en-US' })).toBe('Fri, Jan 1, 2027');
        });
    });

    it('names a run of days by its ends, and one day once', () => {
        expect(daySpanName('2027-03-01', '2027-03-28', 'short', us)).toBe('Mon, Mar 1 to Sun, Mar 28');
        expect(daySpanName('2026-12-28', '2027-01-03', 'full', us)).toBe('Monday, December 28, 2026 to Sunday, January 3');
        expect(daySpanName('2027-03-01', '2027-03-01', 'full', us)).toBe('Monday, March 1');
    });

    it("dates a moment by this device's clock, with its time", () => {
        // 9:30 pm on Monday in Chicago is already Tuesday morning in Kathmandu.
        const moment = '2027-03-02T03:30:00.000Z';
        const plain = (text: string) => text.replace(/\s/g, ' ');
        onDeviceIn('America/Chicago', () => {
            expect(momentDayName(moment, 'full', us)).toBe('Monday, March 1');
            expect(plain(momentName(moment, 'short', us))).toBe('Mon, Mar 1, 9:30 PM');
        });
        onDeviceIn('Asia/Kathmandu', () => {
            expect(plain(momentName(new Date(moment), 'short', us))).toBe('Tue, Mar 2, 9:15 AM');
            expect(plain(momentName(Date.parse(moment), 'full', { ...us, locale: 'en-GB' }))).toBe('Tuesday 2 March, 9:15');
        });
        for (const none of [null, undefined, '', 'not a date']) {
            expect(momentName(none, 'short')).toBe('');
            expect(momentDayName(none, 'short')).toBe('');
        }
    });

    it("follows the device's region", () => {
        expect(dayName('2027-03-01', 'full', { ...us, locale: 'en-GB' })).toBe('Monday 1 March');
        expect(dayName('2027-03-01', 'full', { ...us, locale: 'de-DE' })).toBe('Montag, 1. März');
    });

    it("takes this year from the device's clock when it is not told the family's today", () => {
        const year = new Date().getFullYear();
        expect(dayName(`${year}-06-15`, 'full', { locale: 'en-US' })).not.toContain(String(year));
        expect(dayName(`${year - 1}-06-15`, 'full', { locale: 'en-US' })).toContain(String(year - 1));
    });
});

describe("the family's today", () => {
    it('is the date on the household clock, held on yesterday until the day boundary', () => {
        // 02:30 in Chicago on Monday Nov 2 is still Sunday's family day; 03:00 is Monday's.
        expect(familyDay(new Date('2026-11-02T08:30:00Z'), schedule(), 'America/Chicago')).toBe('2026-11-01');
        expect(familyDay(new Date('2026-11-02T09:00:00Z'), schedule(), 'America/Chicago')).toBe('2026-11-02');
        // Evening in Chicago is already the next day in UTC.
        expect(familyDay(new Date('2026-11-03T03:30:00Z'), schedule(), 'America/Chicago')).toBe('2026-11-02');
        expect(familyDay(new Date('2026-11-08T18:30:00Z'), schedule('00:00'), 'Asia/Kathmandu')).toBe('2026-11-09');
        expect(familyDay(new Date('2026-11-08T18:00:00Z'), schedule('00:00'), 'Asia/Kathmandu')).toBe('2026-11-08');
    });

    it('is the same on a device in another zone once the household has one', () => {
        const instant = new Date('2026-11-08T17:00:00Z'); // Sunday 11 am in Chicago; Sunday night 22:45 in Kathmandu.
        for (const zone of ZONES) {
            expect(onDeviceIn(zone, () => familyDay(instant, schedule(), 'America/Chicago'))).toBe('2026-11-08');
            expect(onDeviceIn(zone, () => familyDay(instant, schedule(), 'Asia/Kathmandu'))).toBe('2026-11-08');
        }
    });

    it("follows the device's own clock until a zone is confirmed", () => {
        const instant = new Date('2026-11-09T05:00:00Z');
        expect(onDeviceIn('America/Chicago', () => familyDay(instant, schedule('00:00'), null))).toBe('2026-11-08');
        expect(onDeviceIn('Asia/Kathmandu', () => familyDay(instant, schedule('00:00'), null))).toBe('2026-11-09');
    });

    it('turns over once on each side of a clock change', () => {
        const zone = 'America/Chicago';
        // The clocks go back at 2 am on Nov 1: 1:30 am happens twice, and both are still Oct 31's family day.
        expect(familyDay(new Date('2026-11-01T06:30:00Z'), schedule(), zone)).toBe('2026-10-31');
        expect(familyDay(new Date('2026-11-01T07:30:00Z'), schedule(), zone)).toBe('2026-10-31');
        expect(familyDay(new Date('2026-11-01T09:00:00Z'), schedule(), zone)).toBe('2026-11-01');
        // They go forward at 2 am on Mar 8, 2026: 3 am comes an hour after 1 am.
        expect(familyDay(new Date('2026-03-08T07:59:00Z'), schedule(), zone)).toBe('2026-03-07');
        expect(familyDay(new Date('2026-03-08T08:00:00Z'), schedule(), zone)).toBe('2026-03-08');
    });

    it('reads a zone it does not know as no zone', () => {
        expect(isTimeZone('America/Chicago')).toBe(true);
        expect(isTimeZone('Mars/Olympus')).toBe(false);
        expect(onDeviceIn('UTC', () => wallClock(new Date('2026-11-02T00:10:00Z'), 'Mars/Olympus'))).toEqual({ day: '2026-11-02', minute: 10 });
        expect(wallClock(new Date('2026-11-02T06:00:00Z'), 'America/Chicago')).toEqual({ day: '2026-11-02', minute: 0 });
    });
});

describe('the Chicago walkthrough', () => {
    const KIDS = ['zoe', 'max', 'ada'];
    const bag = aChore({ id: 'bag', startDate: '2026-11-02', rrule: 'RRULE:FREQ=DAILY', assigneeIds: KIDS });
    const dishes = aChore({ id: 'dishes', startDate: '2026-11-02', rrule: 'RRULE:FREQ=DAILY', rotationType: 'daily', assigneeIds: ['zoe', 'max'] });
    const bowl = aChore({ id: 'bowl', startDate: '2026-11-02', rrule: 'RRULE:FREQ=DAILY', assigneeIds: ['ada'] });

    it('gives all five Monday jobs on their first day, in every zone', () => {
        for (const zone of ZONES) {
            onDeviceIn(zone, () => {
                const monday = dayToDate('2026-11-02');
                const due = [bag, dishes, bowl].flatMap((chore) => (occurrencesBetween(chore, monday, monday).length > 0 ? assigneesOn(chore, monday) : []));
                expect(due.sort()).toEqual(['ada', 'ada', 'max', 'zoe', 'zoe']);
            });
        }
    });

    it("counts Monday in each child's week, in every zone", () => {
        for (const zone of ZONES) {
            onDeviceIn(zone, () => {
                const week = allowancePeriodDetails('zoe', dayToDate('2026-11-02'), dayToDate('2026-11-08'), 14, [aChore({ ...bag, weight: 1 }), aChore({ ...dishes, weight: 2 })], []);
                // A bag every day and dishes on her four turns: Nov 2, 4, 6 and 8.
                expect(week.totalWeight).toBe(7 + 4 * 2);
            });
        }
    });

    it('puts a Saturday van job on Nov 7 and 14 only', () => {
        const van = aChore({ id: 'van', startDate: '2026-11-07', rrule: 'RRULE:FREQ=WEEKLY;BYDAY=SA', isUpForGrabs: true, assigneeIds: ['zoe', 'max'] });
        for (const zone of ZONES) {
            onDeviceIn(zone, () => {
                const days = occurrencesBetween(van, dayToDate('2026-11-02'), dayToDate('2026-11-15')).map(dateToDay);
                expect(days).toEqual(['2026-11-07', '2026-11-14']);
            });
        }
    });
});

describe('allowance windows', () => {
    const MONDAYS = 'RRULE:FREQ=WEEKLY;BYDAY=MO';
    const FROM = dayToDate('2026-11-02');

    it('make a Monday–Sunday week payable on Sunday with no delay, in every zone', () => {
        for (const zone of ZONES) {
            onDeviceIn(zone, () => {
                const saturday = allowanceWindows(MONDAYS, '2026-11-02', 0, FROM, '2026-11-07');
                expect(saturday.map((window) => [dateToDay(window.startDate), dateToDay(window.endDate), window.payableOn, window.state])).toEqual([
                    ['2026-11-02', '2026-11-08', '2026-11-08', 'running'],
                ]);
                const sunday = allowanceWindows(MONDAYS, '2026-11-02', 0, FROM, '2026-11-08');
                expect(sunday.map((window) => window.state)).toEqual(['due']);
            });
        }
    });

    it('make it payable on Monday with one day of delay, showing the payday meanwhile', () => {
        for (const zone of ZONES) {
            onDeviceIn(zone, () => {
                const sunday = allowanceWindows(MONDAYS, '2026-11-02', 1, FROM, '2026-11-08');
                expect(sunday.map((window) => [window.payableOn, window.state])).toEqual([['2026-11-09', 'running']]);
                const monday = allowanceWindows(MONDAYS, '2026-11-02', 1, FROM, '2026-11-09');
                expect(monday.map((window) => [dateToDay(window.startDate), window.payableOn, window.state])).toEqual([
                    ['2026-11-02', '2026-11-09', 'due'],
                    ['2026-11-09', '2026-11-16', 'running'],
                ]);
            });
        }
    });

    it('keep an ended week in view through a longer delay', () => {
        const tuesday = allowanceWindows(MONDAYS, '2026-11-02', 3, FROM, '2026-11-10');
        expect(tuesday.map((window) => [dateToDay(window.endDate), window.payableOn, window.state])).toEqual([
            ['2026-11-08', '2026-11-11', 'waiting'],
            ['2026-11-15', '2026-11-18', 'running'],
        ]);
    });

    it('find a monthly period in progress, however far off its end', () => {
        const windows = allowanceWindows('RRULE:FREQ=MONTHLY;BYMONTHDAY=1', '2026-10-01', 0, dayToDate('2026-10-01'), '2026-11-09');
        expect(windows.map((window) => [dateToDay(window.startDate), dateToDay(window.endDate), window.state])).toEqual([
            ['2026-10-01', '2026-10-31', 'due'],
            ['2026-11-01', '2026-11-30', 'running'],
        ]);
    });

    it('leave out periods that ended before the first unpaid day, and those not begun', () => {
        const windows = allowanceWindows(MONDAYS, '2026-10-05', 0, dayToDate('2026-11-02'), '2026-11-10');
        expect(windows.map((window) => dateToDay(window.startDate))).toEqual(['2026-11-02', '2026-11-09']);
        expect(allowanceWindows(MONDAYS, '2026-12-07', 0, FROM, '2026-11-10')).toEqual([]);
        expect(allowanceWindows('not a rule', '2026-11-02', 0, FROM, '2026-11-10')).toEqual([]);
    });

    it('start the first period on the start date when it is not a payday', () => {
        const windows = allowanceWindows(MONDAYS, '2026-11-04', 0, dayToDate('2026-11-04'), '2026-11-05');
        expect(windows.map((window) => [dateToDay(window.startDate), dateToDay(window.endDate)])).toEqual([['2026-11-04', '2026-11-08']]);
    });
});
