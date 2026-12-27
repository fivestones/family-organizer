import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { changeCalendar, changeEvent, occurrencesOf, removeEvent, repeatsInWords, replacedDates, scopesOf, type CalendarItem, type CalendarItemFields, type DateScope, type Principal, type Repeats } from '@family-organizer/data';
import { readCalendar, toCalendar } from '@family-organizer/data/calendar/reads';
import type { TestDevice } from '@/test/utils/device';
import { household, type Household } from '@/test/utils/data-area';
import { DANA, ELI, FAY, seedFamily } from '@/test/utils/family-fixture';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';

// Changing one date of a repeating event, one and every later one, or all of them, by what the calendar then shows. It
// is done on a device, sent to the real server, and read back.

const parent: Principal = { type: 'parent', familyMemberId: DANA };
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const LESSON = id(202);
const OUTDOORS = id(301);
const ORIGINAL_TZ = process.env.TZ;

let server: TestDatabase;
let home: Household;
let device: TestDevice;
beforeEach(async () => {
    process.env.TZ = 'America/Chicago';
    server = await createTestDatabase();
    await seedFamily(server);
    home = household(() => server);
    device = await home.deviceFor(parent);
});
afterEach(async () => {
    // Whatever a test did, the server took it.
    expect((await home.sync(device)).every((outcome) => outcome.ok)).toBe(true);
    await home.close();
    await server.close();
    process.env.TZ = ORIGINAL_TZ;
});

const events = async () => toCalendar(await readCalendar(device.device.db)).items;

/** Every date the calendar shows, each with its title and, for a timed event, the time in Chicago. */
async function shown(first = '2027-03-01', last = '2027-04-30'): Promise<string[]> {
    const items = await events();
    const replaced = replacedDates(items);
    const time = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', timeStyle: 'short', hourCycle: 'h23' });
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', dateStyle: 'short' });
    return items
        .flatMap((item) => occurrencesOf(item, replaced, new Date(`${first}T00:00:00`), new Date(`${last}T23:59:59`)))
        .map((date) => (date.isAllDay ? `${date.startDate} ${date.title}` : `${day.format(new Date(date.startDate))} ${time.format(new Date(date.startDate))} ${date.title}`))
        .sort();
}
/** An event as someone sees it on a day, to tap. */
async function on(day: string, title?: string): Promise<CalendarItem> {
    const items = await events();
    const found = items
        .filter((item) => !title || item.title === title)
        .flatMap((item) => occurrencesOf(item, replacedDates(items), new Date(`${day}T00:00:00`), new Date(`${day}T23:59:59`)));
    expect(found).toHaveLength(1);
    return found[0] as CalendarItem;
}
const change = async (item: CalendarItem, scope: DateScope | null, fields: CalendarItemFields) => changeCalendar(changeEvent(item, await events(), scope, { fields }).changes);
const remove = async (item: CalendarItem, scope: DateScope | null) => changeCalendar(removeEvent(item, await events(), scope).changes);
const at = (moment: string, minutes = 60): CalendarItemFields => ({ startDate: new Date(moment).toISOString(), endDate: new Date(new Date(moment).getTime() + minutes * 60_000).toISOString() });

/** 4 PM on Thursdays in Chicago, whose clocks go forward on March 14. */
const lesson = (more: CalendarItemFields = {}) =>
    changeCalendar([
        { type: 'saveTag', id: OUTDOORS, name: 'Outdoors' },
        { type: 'save', id: LESSON, fields: { title: 'Lesson', location: 'The pool', isAllDay: false, ...at('2027-03-04T16:00:00-06:00'), timeZone: 'America/Chicago', rrule: 'FREQ=WEEKLY;BYDAY=TH;COUNT=5', ...more }, memberIds: [ELI, FAY], tagIds: [OUTDOORS] },
    ]);
const camp = (more: CalendarItemFields = {}) => changeCalendar([{ type: 'save', id: LESSON, fields: { title: 'Camp', isAllDay: true, startDate: '2027-03-01', endDate: '2027-03-03', rrule: 'FREQ=WEEKLY;COUNT=4', ...more } }]);

describe('which dates a change can be for', () => {
    it('is a choice for an event that repeats, with the later ones left out on its first date', async () => {
        await lesson();
        expect(scopesOf(await on('2027-03-04'), await events())).toEqual(['single', 'all']);
        expect(scopesOf(await on('2027-03-11'), await events())).toEqual(['single', 'following', 'all']);
        await change(await on('2027-03-11'), 'single', { title: 'Swim test' });
        expect(scopesOf(await on('2027-03-11'), await events())).toEqual([]);
        await changeCalendar([{ type: 'save', id: LESSON, fields: { rrule: null } }]);
        expect(scopesOf(await on('2027-03-04'), await events())).toEqual([]);
    });
});

describe('an event that is on several times a day', () => {
    const medicine = () => changeCalendar([{ type: 'save', id: LESSON, fields: { title: 'Medicine', isAllDay: false, ...at('2027-03-12T08:00:00-06:00', 30), timeZone: 'America/Chicago', rrule: 'FREQ=DAILY;BYHOUR=8,20;BYMINUTE=0;COUNT=8' } }]);
    const time = async (day: string, hour: string) => {
        const items = await events();
        const found = items.flatMap((item) => occurrencesOf(item, replacedDates(items), new Date(`${day}T${hour}:00`), new Date(`${day}T${hour}:59`)));
        expect(found).toHaveLength(1);
        return found[0] as CalendarItem;
    };

    it('has one of them removed or changed, and keeps the others of that day', async () => {
        await medicine();
        // The clocks go forward on the 14th.
        const all = ['2027-03-12 08:00', '2027-03-12 20:00', '2027-03-13 08:00', '2027-03-13 20:00', '2027-03-14 08:00', '2027-03-14 20:00', '2027-03-15 08:00', '2027-03-15 20:00'];
        expect(await shown()).toEqual(all.map((moment) => `${moment} Medicine`));
        await remove(await time('2027-03-13', '20:00'), 'single');
        await change(await time('2027-03-14', '08:00'), 'single', at('2027-03-14T09:15:00-05:00', 30));
        expect(await shown()).toEqual([...all.slice(0, 3), '2027-03-14 09:15', ...all.slice(5)].map((moment) => `${moment} Medicine`));
    });

    it('ends in the middle of a day, and goes on otherwise from there', async () => {
        await medicine();
        expect(scopesOf(await time('2027-03-12', '08:00'), await events())).toEqual(['single', 'all']);
        expect(scopesOf(await time('2027-03-12', '20:00'), await events())).toEqual(['single', 'following', 'all']);
        await remove(await time('2027-03-13', '20:00'), 'following');
        expect(await shown()).toEqual(['2027-03-12 08:00 Medicine', '2027-03-12 20:00 Medicine', '2027-03-13 08:00 Medicine']);
    });

    it('is an hour later at each of them once one is', async () => {
        await medicine();
        await change(await time('2027-03-13', '08:00'), 'all', at('2027-03-13T09:00:00-06:00', 30));
        expect((await shown()).slice(0, 4)).toEqual(['2027-03-12 09:00 Medicine', '2027-03-12 21:00 Medicine', '2027-03-13 09:00 Medicine', '2027-03-13 21:00 Medicine']);
    });
});

describe('one date', () => {
    it('is changed alone, for the same people and with the same tags, and changed again', async () => {
        await lesson();
        await change(await on('2027-03-18'), 'single', { title: 'Swim test', ...at('2027-03-19T10:30:00-05:00') });
        const rest = ['2027-03-04 16:00 Lesson', '2027-03-11 16:00 Lesson', '2027-03-25 16:00 Lesson', '2027-04-01 16:00 Lesson'];
        expect(await shown()).toEqual([...rest.slice(0, 2), '2027-03-19 10:30 Swim test', ...rest.slice(2)]);
        const own = await on('2027-03-19');
        expect(own).toMatchObject({ location: 'The pool', recurringEventId: LESSON, recurrenceId: '2027-03-18T21:00:00.000Z', rrule: null, sequence: 0 });
        expect(own.pertainsTo.map((member) => member.id)).toEqual([ELI, FAY]);
        expect(own.tags.map((tag) => tag.name)).toEqual(['Outdoors']);

        await change(own, null, at('2027-03-20T09:00:00-05:00'));
        expect(await shown()).toEqual([...rest.slice(0, 2), '2027-03-20 09:00 Swim test', ...rest.slice(2)]);
    });

    it('is removed, and one with a row of its own does not go back to what the event said', async () => {
        await lesson();
        await remove(await on('2027-03-11'), 'single');
        await change(await on('2027-03-18'), 'single', { title: 'Swim test' });
        await remove(await on('2027-03-18'), null);
        expect(await shown()).toEqual(['2027-03-04 16:00 Lesson', '2027-03-25 16:00 Lesson', '2027-04-01 16:00 Lesson']);
    });

    it('does not come back when a calendar elsewhere had changed it and never took it out', async () => {
        await lesson();
        await changeCalendar([{ type: 'save', id: id(203), fields: { title: 'Lesson', isAllDay: false, ...at('2027-03-12T16:00:00-06:00'), recurringEventId: LESSON, recurrenceId: '20270311T160000' } }]);
        await remove(await on('2027-03-12'), null);
        expect(await shown('2027-03-01', '2027-03-20')).toEqual(['2027-03-04 16:00 Lesson', '2027-03-18 16:00 Lesson']);
    });

    it('is added to the dates the web form lists as taken out, only where it keeps such a list', async () => {
        await camp();
        await remove(await on('2027-03-08'), 'single');
        expect(await on('2027-03-15')).toMatchObject({ exdates: ['2027-03-08'], xProps: null });
        const listed = { mode: 'date', date: '2027-03-08', rangeStart: '2027-03-08', rangeEnd: '2027-03-08' };
        await changeCalendar([{ type: 'save', id: LESSON, fields: { xProps: { kept: 1, recurrenceExceptionRows: [listed] } } }]);
        await remove(await on('2027-03-15'), 'single');
        expect((await on('2027-03-22')).xProps).toEqual({ kept: 1, recurrenceExceptionRows: [listed, { mode: 'date', date: '2027-03-15', rangeStart: '2027-03-15', rangeEnd: '2027-03-15' }] });
        expect(await shown()).toEqual(['2027-03-01 Camp', '2027-03-22 Camp']);
    });
});

describe('a date and those after it', () => {
    it('goes on as a new event with what is left of the count, and the changed dates go along', async () => {
        await lesson();
        await change(await on('2027-03-25'), 'single', { title: 'Swim test' });
        await remove(await on('2027-04-01'), 'single');
        await change(await on('2027-03-18'), 'following', { title: 'Diving', ...at('2027-03-19T17:00:00-05:00', 90) });
        // A day and an hour later, all of them: the test with a row of its own too, and the date taken out is still out.
        expect(await shown()).toEqual(['2027-03-04 16:00 Lesson', '2027-03-11 16:00 Lesson', '2027-03-19 17:00 Diving', '2027-03-26 17:00 Swim test']);
        const diving = await on('2027-03-19');
        expect(diving).toMatchObject({ rrule: 'FREQ=WEEKLY;BYDAY=FR;COUNT=3', recurringEventId: null, location: 'The pool' });
        expect(diving.pertainsTo.map((member) => member.id)).toEqual([ELI, FAY]);
        expect(new Date(diving.endDate).getTime() - new Date(diving.startDate).getTime()).toBe(90 * 60_000);
    });

    it('is removed, with the changed ones among them', async () => {
        await lesson();
        await change(await on('2027-03-11'), 'single', { title: 'Swim test' });
        await change(await on('2027-03-25'), 'single', { title: 'Diving test' });
        await remove(await on('2027-03-18'), 'following');
        expect(await shown()).toEqual(['2027-03-04 16:00 Lesson', '2027-03-11 16:00 Swim test']);
    });

    it('works on days for an all-day event, and shares out a run of days taken out across it', async () => {
        await camp({ rrule: 'FREQ=DAILY;INTERVAL=3', startDate: '2027-03-01', endDate: '2027-03-02', exdates: ['2027-03-07', '2027-03-13'], xProps: { recurrenceExceptionRows: [{ mode: 'range', date: '2027-03-06', rangeStart: '2027-03-06', rangeEnd: '2027-03-13' }] } });
        await change(await on('2027-03-10'), 'following', { title: 'Hike', startDate: '2027-03-11', endDate: '2027-03-12' });
        expect(await shown('2027-03-01', '2027-03-20')).toEqual(['2027-03-01 Camp', '2027-03-04 Camp', '2027-03-11 Hike', '2027-03-17 Hike', '2027-03-20 Hike']);
        expect((await on('2027-03-04')).xProps).toEqual({ recurrenceExceptionRows: [{ mode: 'range', date: '2027-03-06', rangeStart: '2027-03-06', rangeEnd: '2027-03-09' }] });
        expect((await on('2027-03-11')).xProps).toEqual({ recurrenceExceptionRows: [{ mode: 'range', date: '2027-03-11', rangeStart: '2027-03-11', rangeEnd: '2027-03-14' }] });
    });
});

describe('every date', () => {
    it('keeps its dates when only what it says changes, whichever date was open', async () => {
        await lesson({ rdates: ['2027-03-06T10:30:00'] });
        await change(await on('2027-03-06'), 'all', { title: 'Swimming' });
        expect(await shown()).toEqual(['2027-03-04', '2027-03-06', '2027-03-11', '2027-03-18', '2027-03-25', '2027-04-01'].map((day) => `${day} ${day === '2027-03-06' ? '10:30' : '16:00'} Swimming`));
    });

    it('moves by as much as the date that was dragged, at the same time of day across a clock change', async () => {
        await lesson({ rrule: 'FREQ=WEEKLY;BYDAY=TH;UNTIL=20270401T210000Z' });
        await change(await on('2027-03-18'), 'single', { title: 'Swim test' });
        await remove(await on('2027-03-25'), 'single');
        // From before the clocks go forward to after: Thursday at 4 to the next Tuesday at 5.
        await change(await on('2027-03-11'), 'all', at('2027-03-16T17:00:00-05:00'));
        // The rule still ends on April 1, by the same minute later.
        expect(await shown()).toEqual(['2027-03-09 17:00 Lesson', '2027-03-16 17:00 Lesson', '2027-03-23 17:00 Swim test']);
        expect((await on('2027-03-09')).rrule).toBe('FREQ=WEEKLY;BYDAY=TU;UNTIL=20270401T220000Z');
    });

    it('keeps its last date when only the time changes', async () => {
        await lesson({ rrule: 'FREQ=WEEKLY;UNTIL=20270318T210000Z' });
        await change(await on('2027-03-11'), 'all', at('2027-03-11T18:00:00-06:00'));
        expect(await shown()).toEqual(['2027-03-04 18:00 Lesson', '2027-03-11 18:00 Lesson', '2027-03-18 18:00 Lesson']);
    });

    it.each([
        ['the day of the month', 'FREQ=MONTHLY;BYMONTHDAY=1', '2027-03-03', ['2027-03-03', '2027-04-03', '2027-05-03']],
        ['the place of its weekday', 'FREQ=MONTHLY;BYDAY=MO;BYSETPOS=1', '2027-03-10', ['2027-03-10', '2027-04-14', '2027-05-12']],
        ['the place written with the weekday', 'FREQ=MONTHLY;BYDAY=1MO', '2027-03-10', ['2027-03-10', '2027-04-14', '2027-05-12']],
        ['the last week, where not every month has a fifth', 'FREQ=MONTHLY;BYDAY=1MO', '2027-03-31', ['2027-03-31', '2027-04-28', '2027-05-26']],
        ['the month', 'FREQ=YEARLY;BYMONTH=3;BYMONTHDAY=1', '2027-04-02', ['2027-04-02']],
        ['several weekdays', 'FREQ=WEEKLY;BYDAY=MO,WE;COUNT=4', '2027-03-02', ['2027-03-02', '2027-03-04', '2027-03-09', '2027-03-11']],
    ])('moves %s in its rule', async (_what, rrule, to, expected) => {
        await camp({ title: 'Club', endDate: '2027-03-02', rrule });
        await change(await on('2027-03-01'), 'all', { startDate: to, endDate: new Date(new Date(`${to}T00:00:00Z`).getTime() + 86_400_000).toISOString().slice(0, 10) });
        expect((await shown('2027-03-01', '2027-05-31')).map((line) => line.slice(0, 10))).toEqual(expected);
    });

    it('becomes timed, and all-day again, on the same days', async () => {
        await camp({ exdates: ['2027-03-08'] });
        await change(await on('2027-03-15'), 'all', { isAllDay: false, timeZone: 'America/Chicago', ...at('2027-03-15T09:00:00-05:00') });
        expect(await shown()).toEqual(['2027-03-01 09:00 Camp', '2027-03-15 09:00 Camp', '2027-03-22 09:00 Camp']);
        await change(await on('2027-03-22'), 'all', { isAllDay: true, startDate: '2027-03-22', endDate: '2027-03-24' });
        expect(await shown()).toEqual(['2027-03-01 Camp', '2027-03-15 Camp', '2027-03-22 Camp']);
        expect(await on('2027-03-02')).toMatchObject({ startDate: '2027-03-01', endDate: '2027-03-03' });
    });

    it('keeps its time of day in another time zone', async () => {
        await lesson({ rrule: 'FREQ=WEEKLY;BYDAY=TH;UNTIL=20270325T210000Z', exdates: ['2027-03-11T22:00:00.000Z'] });
        // 4 PM in Kathmandu, a quarter past 5 in the morning in Chicago, which its clocks do not change for.
        await change(await on('2027-03-18'), 'all', { timeZone: 'Asia/Kathmandu', ...at('2027-03-18T16:00:00+05:45') });
        expect(await shown()).toEqual(['2027-03-04 04:15 Lesson', '2027-03-18 05:15 Lesson', '2027-03-25 05:15 Lesson']);
    });

    it('is removed with the changed ones, and an event that happens once is just changed and removed', async () => {
        await lesson();
        await change(await on('2027-03-11'), 'single', { title: 'Swim test' });
        await remove(await on('2027-03-18'), 'all');
        expect(await events()).toEqual([]);

        await lesson({ rrule: null });
        await change(await on('2027-03-04'), null, { title: 'Party' });
        expect(await shown()).toEqual(['2027-03-04 16:00 Party']);
        expect(await on('2027-03-04')).toMatchObject({ id: LESSON, sequence: 1 });
        await remove(await on('2027-03-04'), null);
        expect(await events()).toEqual([]);
    });
});

describe('how it repeats', () => {
    const repeat = async (item: CalendarItem, scope: DateScope | null, repeats: Repeats, fields: CalendarItemFields = {}) => changeCalendar(changeEvent(item, await events(), scope, { fields, repeats }).changes);

    it('is changed for every date, or for one and those after it, and never for one alone', async () => {
        await lesson();
        expect(scopesOf(await on('2027-03-11'), await events(), { changesRepeats: true })).toEqual(['following', 'all']);
        expect(scopesOf(await on('2027-03-04'), await events(), { changesRepeats: true })).toEqual(['all']);
        await repeat(await on('2027-03-18'), 'following', { rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TH' });
        expect(await shown('2027-03-01', '2027-04-20')).toEqual(['2027-03-04 16:00 Lesson', '2027-03-11 16:00 Lesson', '2027-03-18 16:00 Lesson', '2027-04-01 16:00 Lesson', '2027-04-15 16:00 Lesson']);
        await repeat(await on('2027-03-11'), 'all', { rrule: 'FREQ=DAILY;COUNT=3' });
        expect(await shown('2027-03-01', '2027-03-17')).toEqual(['2027-03-04 16:00 Lesson', '2027-03-05 16:00 Lesson', '2027-03-06 16:00 Lesson']);
    });

    it('drops a changed date it no longer has, and keeps one it does', async () => {
        await lesson();
        await change(await on('2027-03-11'), 'single', { title: 'Swim test' });
        await change(await on('2027-03-18'), 'single', { title: 'Diving test' });
        await repeat(await on('2027-03-04'), 'all', { rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TH;UNTIL=20270401' });
        expect(await shown()).toEqual(['2027-03-04 16:00 Lesson', '2027-03-18 16:00 Diving test', '2027-04-01 16:00 Lesson']);
    });

    it('can start, and can stop at the date that was open', async () => {
        await lesson({ rrule: null });
        await repeat(await on('2027-03-04'), null, { rrule: 'FREQ=WEEKLY;BYDAY=TH' });
        await change(await on('2027-03-11'), 'single', { title: 'Swim test' });
        await change(await on('2027-04-01'), 'single', { title: 'Diving test' });
        await repeat(await on('2027-03-25'), 'following', { rrule: null });
        expect(await shown()).toEqual(['2027-03-04 16:00 Lesson', '2027-03-11 16:00 Swim test', '2027-03-18 16:00 Lesson', '2027-03-25 16:00 Lesson']);
        await repeat(await on('2027-03-18'), 'all', { rrule: null }, { title: 'Lesson, once' });
        expect(await shown()).toEqual(['2027-03-18 16:00 Lesson, once', '2027-03-25 16:00 Lesson']);
    });

    it('takes the days a form lists as they are, while the event moves', async () => {
        await camp({ rrule: 'FREQ=DAILY;COUNT=9', endDate: '2027-03-02' });
        const days = (first: string, last: string) => ({ mode: 'range' as const, first, last });
        await repeat(await on('2027-03-01'), 'all', { rrule: 'FREQ=DAILY;COUNT=5', takenOut: [days('2027-03-03', '2027-03-05')], added: [days('2027-03-20', '2027-03-20')] }, { startDate: '2027-03-02', endDate: '2027-03-03' });
        expect(await shown()).toEqual(['2027-03-02 Camp', '2027-03-06 Camp', '2027-03-20 Camp']);
        expect(await on('2027-03-02')).toMatchObject({ exdates: ['2027-03-03', '2027-03-04', '2027-03-05'], xProps: { recurrenceExceptionRows: [{ mode: 'range', date: '2027-03-03', rangeStart: '2027-03-03', rangeEnd: '2027-03-05' }] } });
        // Only its later days, for an event that goes on from one of them.
        await repeat(await on('2027-03-06'), 'following', { rrule: 'FREQ=DAILY;COUNT=3', takenOut: [days('2027-03-03', '2027-03-05'), days('2027-03-07', '2027-03-07')] });
        expect(await on('2027-03-06')).toMatchObject({ exdates: ['2027-03-07'], rrule: 'FREQ=DAILY;COUNT=3' });
        expect(await shown()).toEqual(['2027-03-02 Camp', '2027-03-06 Camp', '2027-03-08 Camp', '2027-03-20 Camp']);
    });
});

describe('how it repeats, in words', () => {
    it.each([
        [null, null],
        ['FREQ=DAILY', 'Every day'],
        ['FREQ=WEEKLY;INTERVAL=2;BYDAY=TH', 'Every 2 weeks on Thursday'],
        ['FREQ=WEEKLY;BYDAY=TH;COUNT=5', 'Every week on Thursday, 5 times'],
        // Until its last date, however its end is written: here a moment short of the next one.
        ['FREQ=WEEKLY;BYDAY=TH;UNTIL=20270325T205959Z', 'Every week on Thursday, until March 18, 2027'],
        ['FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', 'Every weekday'],
        ['FREQ=MONTHLY;BYDAY=TH;BYSETPOS=1', 'Every month on the first Thursday'],
        ['FREQ=MONTHLY;INTERVAL=2;BYDAY=SA,SU;BYSETPOS=-1', 'Every 2 months on the last weekend day'],
        ['FREQ=MONTHLY;BYMONTHDAY=4', 'Every month on the 4th'],
        ['FREQ=NEVER', null],
    ])('%s is %s', async (rrule, words) => {
        await lesson({ rrule });
        expect(repeatsInWords((await events())[0] as CalendarItem)).toBe(words);
    });
});
