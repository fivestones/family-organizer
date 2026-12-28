import { describe, expect, it } from 'vitest';
import { addressOf, allOf, checkedPointer, describeThing, isAddress, PAGES, readAddress, THING_KINDS, waysUp, type Address, type ThingKind, type ThingRows } from '@family-organizer/data';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [BIOLOGY, CHAPTER, LAB, STEP, PHOTO] = [id(1), id(2), id(3), id(4), id(5)];

const rows: ThingRows = {
    series: new Map([[BIOLOGY, { name: 'Biology' }]]),
    tasks: new Map([
        [CHAPTER, { title: 'Chapter 4', seriesId: BIOLOGY, parentId: null, state: 'not_started' }],
        [LAB, { title: 'Lab report', seriesId: BIOLOGY, parentId: CHAPTER, state: 'needs_review' }],
        [STEP, { title: ' ', seriesId: BIOLOGY, parentId: LAB, state: 'done' }],
    ]),
    files: new Map([[PHOTO, { name: 'cells.jpg', taskId: LAB }]]),
};
const pointer = (address: Address, name = 'What it was called', within: Address[] = []) => ({ address, name, within });

describe('an address', () => {
    it('names a kind of thing and which, and reads back as it was written', () => {
        for (const kind of THING_KINDS) {
            const which = kind === 'all' ? 'chores' : LAB;
            expect(readAddress(addressOf(kind, which))).toEqual({ kind, id: which });
        }
        expect(PAGES.map(allOf)).toEqual(['all:tasks', 'all:chores', 'all:calendar', 'all:money']);
    });

    it('is nothing else', () => {
        const wrong = ['', 'task', 'task:', `task:${LAB} `, `task:${LAB.toUpperCase()}`.replace('8000', 'ABCD'), `person:${LAB}`, 'all:secrets', `all:${LAB}`, 'constructor:x', ':', null, 7, {}, [`task:${LAB}`]];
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
