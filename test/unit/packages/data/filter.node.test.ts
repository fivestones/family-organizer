import { describe, expect, it } from 'vitest';
import { applyFilter, authorsIn, chooseFrom, filterOn, isNarrowed, passes, type Address, type FilterLine, type MessageFilter, type Pointer } from '@family-organizer/data';
import { toOutline } from '@family-organizer/data/things/filter';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [DANA, ELI, SAM] = ['dana', 'eli', 'sam'];
const [BIOLOGY, FRENCH, CHAPTER, LAB, GONE, VERBS, PHOTO] = [1, 2, 3, 4, 5, 6, 7].map(id);
const biology: Address = `series:${BIOLOGY}`;
const chapter: Address = `task:${CHAPTER}`;
const lab: Address = `task:${LAB}`;
const gone: Address = `task:${GONE}`;
const photo: Address = `task_file:${PHOTO}`;
const verbs: Address = `task:${VERBS}`;
const pointer = (address: Address, name: string, ...within: Address[]): Pointer => ({ address, name, within });

const task = (which: string, title: string, task_series_id: string, parent_task_id: string | null = null) => ({ id: which, title, task_series_id, parent_task_id, workflow_state: 'in_progress' });
const SAID: Array<[author: string, about: Address | null]> = [
    [ELI, null], [ELI, lab], [DANA, lab], [SAM, chapter], [DANA, biology], [DANA, 'all:tasks'], [ELI, gone], [DANA, photo], [ELI, verbs], [SAM, 'all:calendar'], [DANA, null],
];
const outline = toOutline({
    said: SAID.map(([author, about], index) => [String(index), author, about]),
    // The latest first.
    pointers: [pointer('all:calendar', 'The calendar'), pointer(verbs, 'Verbs'), pointer(photo, 'cells.jpg'), pointer(gone, 'Old quiz', biology, 'all:tasks'), pointer('all:tasks', 'All task series'), pointer(biology, 'Biology'), pointer(chapter, 'Chapter 4'), pointer(lab, 'Lab report')],
    rows: {
        series: [{ id: BIOLOGY, name: 'Biology' }, { id: FRENCH, name: 'French' }],
        tasks: [task(CHAPTER, 'Chapter 4', BIOLOGY), task(LAB, 'Lab report', BIOLOGY, CHAPTER), task(VERBS, 'Verbs', FRENCH)],
        files: [{ id: PHOTO, name: 'cells.jpg', task_id: LAB }],
        chores: [],
        events: [],
    },
});
const counts = (lines: FilterLine[]) => lines.map(({ name, choices }) => [name, ...choices.map((each) => `${each.name} ${each.count}`)]);

describe('the filter', () => {
    it('has a line for each way up from what it was opened from, and says how many messages each step shows', () => {
        const { lines, name, ids } = applyFilter(outline, filterOn(lab));
        expect(counts(lines)).toEqual([
            ['Just this', 'Lab report 3'],
            ['Task series', 'Chapter 4 4', 'Biology 6', 'All task series 8'],
            ['Everything', 'Anything in the app 9', 'All messages 11'],
        ]);
        // Its picture is in it.
        expect([name, ids]).toEqual(['Lab report', ['1', '2', '7']]);
    });

    it('shows only what is about a step itself with the switch off', () => {
        const { lines, ids } = applyFilter(outline, { ...filterOn(lab), withInside: false });
        expect(counts(lines).slice(0, 2)).toEqual([['Just this', 'Lab report 2'], ['Task series', 'Chapter 4 1', 'Biology 1', 'All task series 1']]);
        expect(ids).toEqual(['1', '2']);
    });

    it('keeps the name of a task that was deleted, and has it under its series', () => {
        const { lines, ids } = applyFilter(outline, filterOn(gone));
        expect(counts(lines).slice(0, 2)).toEqual([['Just this', 'Old quiz 1'], ['Task series', 'Biology 6', 'All task series 8']]);
        expect(ids).toEqual(['6']);
        expect(applyFilter(outline, filterOn(biology)).ids).toContain('6');
    });

    it('offers what was talked about lately and the kinds where nothing is chosen, and starts from the one that is', () => {
        const nothing = filterOn(null);
        expect(isNarrowed(nothing)).toBe(false);
        const { lines, ids } = applyFilter(outline, nothing);
        expect(counts(lines)).toEqual([
            ['Lately', 'Verbs 1', 'cells.jpg 1', 'Old quiz 1', 'Biology 6', 'Chapter 4 4'],
            ['Kinds', 'Task series 8', 'Chores 0', 'Calendar 1', 'Money 0'],
            ['Everything', 'Anything in the app 9', 'All messages 11'],
        ]);
        expect(ids).toHaveLength(SAID.length);
        const chosen = chooseFrom({ ...nothing, authorId: ELI, withInside: false }, lines[0]!, biology);
        expect(chosen).toEqual({ thing: biology, step: biology, withInside: false, authorId: ELI, isAlone: true });
        // A step up from a thing keeps the thing, and so the lines.
        expect(chooseFrom(chosen, applyFilter(outline, chosen).lines[1]!, 'all:tasks')).toMatchObject({ thing: biology, step: 'all:tasks' });
        expect(chooseFrom(nothing, lines[2]!, 'anything')).toMatchObject({ thing: null, step: 'anything' });
    });

    it('narrows to one person, by itself or with something chosen', () => {
        const fromEli = { ...filterOn(null), authorId: ELI };
        expect(isNarrowed(fromEli)).toBe(true);
        expect(applyFilter(outline, fromEli).ids).toEqual(['0', '1', '6', '8']);
        expect(applyFilter(outline, { ...filterOn(biology), authorId: ELI }).ids).toEqual(['1', '6']);
        expect(authorsIn(outline)).toEqual([DANA, ELI, SAM]);
    });

    it('shows as many messages as each step says, whatever is chosen', () => {
        for (const thing of [null, ...Array.from(outline.things.keys())] as Array<Address | null>)
            for (const withInside of [true, false])
                for (const authorId of [null, DANA, ELI, SAM]) {
                    const filter: MessageFilter = { ...filterOn(thing), withInside, authorId };
                    for (const line of applyFilter(outline, filter).lines)
                        for (const { step, count } of line.choices) {
                            const then = chooseFrom(filter, line, step);
                            const { ids } = applyFilter(outline, then);
                            expect(ids, JSON.stringify(then)).toHaveLength(count);
                            // One that is still on its way is held to the same.
                            expect(SAID.flatMap(([author, about], index) => (passes(outline, then, { authorId: author, about: about && pointer(about, '') }) ? [String(index)] : []))).toEqual(ids);
                        }
                }
    });
});
