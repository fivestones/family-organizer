import { describe, expect, it } from 'vitest';
import { COMMON_REPEATS, commonRepeatOf, commonRule, untilOf, withUntil } from '@family-organizer/data';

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
        ['FREQ=MONTHLY;BYDAY=2WE', null],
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
