import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addressOn, allOf, applyFilter, checkedPointer, describeThing, filterOn, isAddress, PAGES, pointerToChore, pointerToEvent, readAddress, THING_KINDS, TIME_OF, waysUp, withinOf, type Address, type EventRow, type ThingKind, type ThingRows } from '@family-organizer/data';
import { aChore } from '@/test/utils/chores';
import { freezeTime, restoreTime } from '@/test/utils/fake-clock';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [BIOLOGY, CHAPTER, LAB, STEP, PHOTO] = [id(1), id(2), id(3), id(4), id(5)];
const [DISHES, SOCCER, FINAL, PICNIC, CANCELED] = [id(10), id(20), id(21), id(22), id(23)];

// March 1, 2027 is a Monday. The names of days leave out the year they are in.
beforeEach(() => void freezeTime('2027-03-01T18:00:00Z'));
afterEach(restoreTime);

const event = (which: string, fields: Partial<EventRow>): EventRow => ({
    id: which, title: 'Soccer', description: null, location: null, url: null, isAllDay: true, startDate: '2027-02-06', endDate: '2027-02-07', timeZone: null, nepaliStart: null, status: 'confirmed',
    eventType: 'default', visibility: 'default', transparency: 'opaque', priority: null, uid: null, sequence: 0, dtStamp: null, lastModified: null, rrule: null, rdates: [], exdates: [], recurringEventId: null,
    recurrenceId: null, recurrenceIdRange: null, organizer: null, attendees: null, alarms: null, xProps: null, travelDurationBeforeMinutes: null, travelDurationAfterMinutes: null, sourceType: null,
    sourceReadOnly: false, sourceSyncStatus: null, sourceCalendarName: null, sourceExternalId: null, sourceRemoteUrl: null, createdAt: '', updatedAt: '', ...fields,
});
/** Every Saturday, less February 20. The one on March 13 is the final, and was moved to the Sunday. */
const soccer = event(SOCCER, { rrule: 'FREQ=WEEKLY;BYDAY=SA', exdates: ['2027-02-20'] });
const final = event(FINAL, { title: 'Soccer final', startDate: '2027-03-14', endDate: '2027-03-15', recurringEventId: SOCCER, recurrenceId: '2027-03-13' });
const picnic = event(PICNIC, { title: 'Picnic', startDate: '2027-03-06', endDate: '2027-03-08' });
const canceled = event(CANCELED, { title: 'Dentist', sourceType: 'apple-caldav', sourceSyncStatus: 'cancelled' });

const rows: ThingRows = {
    series: new Map([[BIOLOGY, { name: 'Biology' }]]),
    tasks: new Map([
        [CHAPTER, { title: 'Chapter 4', seriesId: BIOLOGY, parentId: null, state: 'not_started' }],
        [LAB, { title: 'Lab report', seriesId: BIOLOGY, parentId: CHAPTER, state: 'needs_review' }],
        [STEP, { title: ' ', seriesId: BIOLOGY, parentId: LAB, state: 'done' }],
    ]),
    files: new Map([[PHOTO, { name: 'cells.jpg', taskId: LAB }]]),
    chores: new Map([[DISHES, { title: 'Dishes' }]]),
    events: new Map([soccer, final, picnic, canceled].map((each) => [each.id, each])),
};
const pointer = (address: Address, name = 'What it was called', within: Address[] = []) => ({ address, name, within });

describe('an address', () => {
    it('names a kind of thing and which, and reads back as it was written', () => {
        for (const kind of THING_KINDS) {
            const which = kind === 'all' ? 'chores' : LAB;
            const day = kind in TIME_OF ? '2027-03-01' : undefined;
            expect(readAddress(`${kind}:${which}${day ? `.${day}` : ''}`)).toEqual({ kind, id: which, day });
        }
        expect(addressOn('chore_on', DISHES, '2027-03-01')).toBe(`chore_on:${DISHES}.2027-03-01`);
        expect(PAGES.map(allOf)).toEqual(['all:tasks', 'all:chores', 'all:calendar', 'all:money']);
    });

    it('is nothing else', () => {
        const wrong = ['', 'task', 'task:', `task:${LAB} `, `task:${LAB.toUpperCase()}`.replace('8000', 'ABCD'), `person:${LAB}`, 'all:secrets', `all:${LAB}`, 'constructor:x', ':', null, 7, {}, [`task:${LAB}`],
            `chore_on:${DISHES}`, `chore_on:${DISHES}.`, `chore_on:${DISHES}.today`, `event_on:${SOCCER}.2027-13-01`, `event_on:${SOCCER}.2027-03-01.2`, `event_on:${SOCCER}.2027-03-01T10:00`, `chore:${DISHES}.2027-03-01`, 'chore_on:.2027-03-01'];
        expect(wrong.filter(isAddress)).toEqual([]);
        expect(checkedPointer(pointer('all:tasks', '  All \n the   tasks '))).toEqual({ address: 'all:tasks', name: 'All the tasks', within: [] });
        expect([null, undefined, 'all:tasks', { address: 'all:tasks' }].map(checkedPointer)).toEqual([null, null, null, null]);
    });
});

describe('the ways up', () => {
    const up = (address: Address, wasWithin: Address[] = []) => waysUp(address, rows, wasWithin).map(({ name, steps }) => [name, ...steps.map((step) => step.name)]);

    it('lead from each kind of thing to everything of its kind', () => {
        const each: Record<ThingKind, [Address, string[][]]> = {
            task_file: [`task_file:${PHOTO}`, [['Task series', 'Lab report', 'Chapter 4', 'Biology', 'All task series']]],
            task: [`task:${LAB}`, [['Task series', 'Chapter 4', 'Biology', 'All task series']]],
            series: [`series:${BIOLOGY}`, [['Task series', 'All task series']]],
            chore: [`chore:${DISHES}`, [['Chores', 'All chores']]],
            chore_on: [`chore_on:${DISHES}.2027-03-01`, [['Chores', 'Every time', 'All chores']]],
            event: [`event:${SOCCER}`, [['Calendar', 'The calendar']]],
            event_on: [`event_on:${SOCCER}.2027-03-06`, [['Calendar', 'Every time', 'The calendar']]],
            all: ['all:chores', []],
        };
        for (const kind of THING_KINDS) expect([kind, up(each[kind][0])]).toEqual([kind, each[kind][1]]);
    });

    it('go by what a deleted thing was in, as far as that is still there', () => {
        const gone = `task:${id(90)}` as Address;
        expect(up(gone, [`task:${CHAPTER}`, `series:${BIOLOGY}`, 'all:tasks'])).toEqual([['Task series', 'Chapter 4', 'Biology', 'All task series']]);
        expect(up(gone, [`series:${id(91)}`, 'all:tasks'])).toEqual([['Task series', 'All task series']]);
        expect(up(gone)).toEqual([]);
    });

    it('end for headings that are each under the other', () => {
        const ring: ThingRows = { ...rows, tasks: new Map([[LAB, { title: 'One', seriesId: BIOLOGY, parentId: CHAPTER, state: '' }], [CHAPTER, { title: 'Two', seriesId: BIOLOGY, parentId: LAB, state: '' }]]) };
        expect(waysUp(`task:${LAB}`, ring)[0].steps.map(({ name }) => name)).toEqual(['Two', 'One', 'Biology', 'All task series']);
    });
});

describe('a thing as a label shows it', () => {
    const shown = (address: Address) => {
        const { name, under, opens, isDeleted, goThere } = describeThing(pointer(address), rows);
        return { name, under, opens, isDeleted, goThere };
    };

    it('says what it is called now, where it belongs and how it stands', () => {
        expect(shown(`task:${LAB}`)).toEqual({ name: 'Lab report', under: 'Biology · Needs review', opens: true, isDeleted: false, goThere: 'Open in Biology' });
        expect(shown(`task_file:${PHOTO}`)).toEqual({ name: 'cells.jpg', under: 'Lab report · Biology', opens: true, isDeleted: false, goThere: 'Open in Biology' });
        expect(shown(`series:${BIOLOGY}`)).toEqual({ name: 'Biology', under: 'Task series', opens: true, isDeleted: false, goThere: 'Open Biology' });
        expect(shown('all:calendar')).toEqual({ name: 'The calendar', under: '', opens: true, isDeleted: false, goThere: 'Open the calendar' });
        expect(shown(`task:${STEP}`).name).toBe('Untitled task');
    });

    it('keeps the name of one that was deleted, and does not open', () => {
        expect(shown(`task:${id(90)}`)).toEqual({ name: 'What it was called', under: 'Deleted', opens: false, isDeleted: true, goThere: '' });
    });

    it('shows only the name of a kind this version does not know', () => {
        expect(shown('comet:1986' as Address)).toEqual({ name: 'What it was called', under: '', opens: false, isDeleted: false, goThere: '' });
    });
});

describe('one time of something', () => {
    const shown = (address: Address, more: Partial<ThingRows> = {}, within: Address[] = []) => {
        const { name, inFull, under, opens, isDeleted, goThere, everyTime } = describeThing(pointer(address, 'What it was called', within), { ...rows, ...more });
        return { name, inFull, under, opens, isDeleted, goThere, everyTime: everyTime?.address ?? null };
    };
    const onDay = (day: string): Address => `event_on:${SOCCER}.${day}`;

    it('is a day of a chore, or the chore itself where it is only ever due once', () => {
        const dishes = aChore({ id: DISHES, title: 'Dishes' });
        expect(pointerToChore(dishes, '2027-03-01')).toEqual({ address: `chore_on:${DISHES}.2027-03-01`, name: 'Dishes', within: [`chore:${DISHES}`, 'all:chores'] });
        expect(pointerToChore(dishes)).toEqual({ address: `chore:${DISHES}`, name: 'Dishes', within: ['all:chores'] });
        expect(pointerToChore(aChore({ id: DISHES, title: '', rrule: null }), '2027-03-01')).toEqual({ address: `chore:${DISHES}`, name: 'Untitled chore', within: ['all:chores'] });
    });

    it('is a date of a repeating event, and stays that date when it is changed alone or moved', () => {
        const date = { ...soccer, startDate: '2027-03-06', endDate: '2027-03-07' };
        expect(pointerToEvent(date)).toEqual({ address: onDay('2027-03-06'), name: 'Soccer', within: [`event:${SOCCER}`, 'all:calendar'] });
        expect(pointerToEvent(final, soccer)).toEqual({ address: onDay('2027-03-13'), name: 'Soccer final', within: [`event:${SOCCER}`, 'all:calendar'] });
        expect(pointerToEvent(picnic)).toEqual({ address: `event:${PICNIC}`, name: 'Picnic', within: ['all:calendar'] });
    });

    it('is the day it has where the event is, whichever day that is here, before and after it was changed', () => {
        // 9 PM on Mondays in Los Angeles, which is Tuesday in UTC.
        const lesson = event(SOCCER, { isAllDay: false, startDate: '2027-02-02T05:00:00.000Z', endDate: '2027-02-02T06:00:00.000Z', timeZone: 'America/Los_Angeles', rrule: 'FREQ=WEEKLY' });
        const moved = event(FINAL, { isAllDay: false, startDate: '2027-03-04T05:00:00.000Z', endDate: '2027-03-04T06:00:00.000Z', recurringEventId: SOCCER, recurrenceId: '2027-03-02T05:00:00.000Z' });
        const was = pointerToEvent({ ...lesson, startDate: '2027-03-02T05:00:00.000Z', endDate: '2027-03-02T06:00:00.000Z' });
        expect(was.address).toBe(onDay('2027-03-01'));
        expect(pointerToEvent(moved, lesson).address).toBe(was.address);
        expect(shown(was.address, { events: new Map([[SOCCER, lesson]]) })).toMatchObject({ opens: true, everyTime: `event:${SOCCER}` });
        expect(shown(was.address, { events: new Map([[SOCCER, lesson], [FINAL, moved]]) }).under).not.toBe(shown(was.address, { events: new Map([[SOCCER, lesson]]) }).under);
    });

    it('says which day it is, and what is on then', () => {
        const there = { opens: true, isDeleted: false, goThere: 'Show on the calendar', everyTime: `event:${SOCCER}` };
        expect(shown(onDay('2027-03-06'))).toEqual({ ...there, name: 'Soccer', inFull: 'Soccer, Sat, Mar 6', under: 'Sat, Mar 6' });
        // Its address keeps the date it had. What stands under it is when it is now.
        expect(shown(onDay('2027-03-13'))).toEqual({ ...there, name: 'Soccer final', inFull: 'Soccer final, Sat, Mar 13', under: 'Sun, Mar 14' });
        expect(shown(`event:${SOCCER}`)).toMatchObject({ name: 'Soccer', inFull: 'Soccer', under: 'Every week on Saturday', everyTime: null });
        expect(shown(`event:${PICNIC}`)).toMatchObject({ name: 'Picnic', under: 'Sat, Mar 6 to Sun, Mar 7', everyTime: null });

        const standing = new Map([[`chore_on:${DISHES}.2027-03-01`, 'Mon, Mar 1 · Eli · Done']]);
        expect(shown(`chore_on:${DISHES}.2027-03-01`, { standing })).toEqual({ name: 'Dishes', inFull: 'Dishes, Mon, Mar 1', under: 'Mon, Mar 1 · Eli · Done', opens: true, isDeleted: false, goThere: 'Open in Chores', everyTime: `chore:${DISHES}` });
        expect(shown(`chore_on:${DISHES}.2026-03-01`).under).toBe('Sun, Mar 1, 2026');
    });

    it('is off the calendar once its date is, and stays under the event', () => {
        for (const day of ['2027-02-20', '2027-03-03']) {
            expect(shown(onDay(day), {}, [`event:${SOCCER}`, 'all:calendar'])).toMatchObject({ name: 'What it was called', opens: false, isDeleted: true, goThere: '', everyTime: `event:${SOCCER}` });
            expect(waysUp(onDay(day), rows, [`event:${SOCCER}`, 'all:calendar'])[0]?.steps.map(({ name }) => name)).toEqual(['Every time', 'The calendar']);
        }
        expect(shown(onDay('2027-02-20')).under).toBe('Sat, Feb 20 · Not on the calendar now');
    });

    it('keeps its name and its day once what it is a time of is deleted, here or on the calendar it came from', () => {
        const gone = { name: 'What it was called', opens: false, isDeleted: true, everyTime: null };
        expect(shown(`chore_on:${id(90)}.2027-03-01`)).toMatchObject({ ...gone, inFull: 'What it was called, Mon, Mar 1', under: 'Mon, Mar 1 · Deleted' });
        expect(shown(`event_on:${id(90)}.2027-03-06`)).toMatchObject({ ...gone, under: 'Sat, Mar 6 · Deleted' });
        expect(shown(`event:${CANCELED}`)).toMatchObject({ ...gone, under: 'Deleted' });
        expect(withinOf(`chore_on:${id(90)}.2027-03-01`, rows, [`chore:${id(90)}`, 'all:chores'])).toEqual([`chore:${id(90)}`, 'all:chores']);
    });

    it('is told from the others in the filter, which counts them all under the chore', () => {
        const monday: Address = `chore_on:${DISHES}.2027-03-01`;
        const tuesday: Address = `chore_on:${DISHES}.2027-03-02`;
        const about: Address[] = [monday, tuesday, monday, `chore:${DISHES}`, 'all:chores', onDay('2027-03-06')];
        const outline = {
            said: about.map((each, index) => ({ id: String(index), authorId: 'eli', about: each })),
            things: new Map(about.map((each) => [each, describeThing(pointer(each), rows)])),
        };
        const { lines, name } = applyFilter(outline, filterOn(monday));
        expect(name).toBe('Dishes, Mon, Mar 1');
        expect(lines.slice(0, 2).map((line) => [line.name, ...line.choices.map((each) => `${each.name} ${each.count}`)])).toEqual([['Just this', 'Dishes, Mon, Mar 1 2'], ['Chores', 'Every time 4', 'All chores 5']]);
        // On the bar over the messages there is no line to say what "Every time" is of.
        expect(applyFilter(outline, { ...filterOn(monday), step: `chore:${DISHES}` })).toMatchObject({ name: 'Dishes', ids: ['0', '1', '2', '3'] });
        expect(applyFilter(outline, filterOn(null)).lines[0]?.choices.map((each) => each.name)).toEqual(['Dishes, Mon, Mar 1', 'Dishes, Tue, Mar 2', 'Dishes', 'Soccer, Sat, Mar 6']);
    });
});
