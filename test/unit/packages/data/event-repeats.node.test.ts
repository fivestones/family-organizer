import { describe, expect, it } from 'vitest';
import { COMMON_REPEATS, commonRepeatOf, commonRule, occurrencesOf, repeatsInWords, untilOf, withTimesMoved, withUntil } from '@family-organizer/data';

// How a form names the ways an event repeats, and where it ends.

const WEDNESDAY = '2027-03-10';

describe('the ways to repeat that a form offers', () => {
    it('are each known again from the rule they make', () => {
        for (const name of COMMON_REPEATS) {
            expect(commonRepeatOf(commonRule(name, WEDNESDAY), WEDNESDAY)).toBe(name);
            expect(commonRepeatOf(withUntil(commonRule(name, WEDNESDAY), '2027-06-01'), WEDNESDAY)).toBe(name);
        }
    });

    it.each([
        ['FREQ=WEEKLY', 'weekly'],
        ['RRULE:FREQ=WEEKLY;INTERVAL=1;WKST=SU;BYDAY=WE', 'weekly'],
        ['FREQ=WEEKLY;INTERVAL=2;COUNT=6', 'biweekly'],
        ['FREQ=MONTHLY;BYMONTHDAY=10', 'monthly'],
        ['FREQ=DAILY;UNTIL=20270401T045959Z', 'daily'],
        ['FREQ=WEEKLY;BYDAY=TH', null],
        ['FREQ=WEEKLY;BYDAY=MO,WE', null],
        ['FREQ=MONTHLY;BYDAY=2WE', 'monthlyOn'],
        ['FREQ=MONTHLY;BYDAY=3WE', null],
        ['FREQ=MONTHLY;BYMONTHDAY=11', null],
        ['FREQ=DAILY;INTERVAL=3', null],
    ])('%s on a Wednesday the 10th is %s', (rule, name) => expect(commonRepeatOf(rule, WEDNESDAY)).toBe(name));
});

describe('the last day a rule gives', () => {
    it('is read however it was written, and is the day it is where the event is', () => {
        expect(untilOf('FREQ=DAILY')).toBeNull();
        expect(untilOf('FREQ=DAILY;COUNT=3')).toBeNull();
        expect(untilOf('FREQ=DAILY;UNTIL=20270401')).toBe('2027-04-01');
        expect(untilOf('RRULE:FREQ=DAILY;UNTIL=20270401T045959Z', 'America/Chicago')).toBe('2027-03-31');
    });

    it('takes the place of the end there was', () => {
        expect(withUntil('FREQ=DAILY;COUNT=3', '2027-04-01')).toBe('FREQ=DAILY;UNTIL=20270401');
        expect(withUntil('RRULE:FREQ=WEEKLY;UNTIL=20270301;BYDAY=WE', '2027-04-01')).toBe('FREQ=WEEKLY;BYDAY=WE;UNTIL=20270401');
        expect(withUntil('FREQ=DAILY;UNTIL=20270401', null)).toBe('FREQ=DAILY');
    });
});

describe('an event that is on several times a day', () => {
    const medicine = { id: 'medicine', isAllDay: false, startDate: '2027-03-10T08:00:00.000Z', endDate: '2027-03-10T08:30:00.000Z', timeZone: 'UTC', rrule: 'FREQ=DAILY;BYHOUR=8,14,20;BYMINUTE=0' };
    const starts = (item: Record<string, unknown>, from = '2027-03-10T00:00:00Z', to = '2027-03-11T23:59:59Z', replaced = new Map<string, string[]>()) =>
        occurrencesOf({ ...medicine, ...item } as any, replaced, new Date(from), new Date(to)).map(({ startDate }) => startDate.slice(8, 16));

    it('is on at each of them', () => {
        expect(starts({})).toEqual(['10T08:00', '10T14:00', '10T20:00', '11T08:00', '11T14:00', '11T20:00']);
        expect(starts({ rrule: 'FREQ=HOURLY;INTERVAL=5;UNTIL=20270311' })).toEqual(['10T08:00', '10T13:00', '10T18:00', '10T23:00', '11T04:00', '11T09:00', '11T14:00', '11T19:00']);
    });

    it('is not on at one that is taken out, or has an event of its own, and still is at the rest of that day', () => {
        expect(starts({ exdates: ['2027-03-10T14:00:00.000Z'] })).toEqual(['10T08:00', '10T20:00', '11T08:00', '11T14:00', '11T20:00']);
        expect(starts({}, undefined, undefined, new Map([['medicine', ['2027-03-11T08:00:00.000Z']]]))).toEqual(['10T08:00', '10T14:00', '10T20:00', '11T14:00', '11T20:00']);
        expect(starts({ exdates: ['2027-03-10'] })).toEqual(['11T08:00', '11T14:00', '11T20:00']);
    });

    it('is on once a day when it is all day', () => {
        for (const rrule of [medicine.rrule, 'FREQ=HOURLY;INTERVAL=2']) expect(starts({ rrule, isAllDay: true, startDate: '2027-03-10', endDate: '2027-03-11' }, '2027-03-10T12:00:00Z', '2027-03-12T12:00:00Z').length, rrule).toBe(3);
    });

    it.each([
        ['FREQ=DAILY;BYHOUR=8,20;BYMINUTE=0', 'Every day at 8 AM and 8 PM'],
        ['FREQ=DAILY;BYHOUR=8,10,12,14;BYMINUTE=30', 'Every 2 hours from 8:30 AM to 2:30 PM'],
        ['FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=9,10,11;BYMINUTE=0', 'Every hour from 9 AM to 11 AM, every weekday'],
        ['FREQ=WEEKLY;BYDAY=SU,MO,TU,WE,TH,FR;BYHOUR=8,20;BYMINUTE=0', 'Every day at 8 AM and 8 PM, but not on Saturday'],
        ['FREQ=HOURLY;INTERVAL=8;UNTIL=20270312', 'Every 8 hours, until March 12, 2027'],
        ['FREQ=HOURLY', 'Every hour'],
    ])('%s is said as %s', (rrule, words) => expect(repeatsInWords({ ...medicine, rrule } as any)).toBe(words));

    it('has its times go along with it', () => {
        expect(withTimesMoved('FREQ=DAILY;BYHOUR=8,20;BYMINUTE=0;COUNT=4', 90)).toBe('FREQ=DAILY;BYHOUR=9,21;BYMINUTE=30;COUNT=4');
        expect(withTimesMoved('FREQ=DAILY;BYHOUR=8,20;BYMINUTE=0', -540)).toBe('FREQ=DAILY;BYHOUR=11,23;BYMINUTE=0');
        expect(withTimesMoved('FREQ=DAILY', 90)).toBe('FREQ=DAILY');
    });
});

describe('days of the week that a rule leaves out', () => {
    it.each([
        ['FREQ=DAILY;INTERVAL=3;BYDAY=SU,MO,TU,WE,TH,FR', 'Every 3 days, but not on Saturday'],
        ['FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR,SA', 'Every day, but not on Sunday'],
        ['FREQ=WEEKLY;BYDAY=MO,WE', 'Every week on Monday, Wednesday'],
    ])('%s is said as %s', (rrule, words) => expect(repeatsInWords({ id: 'x', isAllDay: true, startDate: '2027-03-10', endDate: '2027-03-11', timeZone: null, rrule } as any)).toBe(words));
});
