import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applyFilter, choresOnFor, describeThing, eventsOnFor, filterOn, openThread, pointMessage, removeMessage, sendMessage, type CalendarItem, type Address, type Pointer, type Principal } from '@family-organizer/data';
import { readDiscussed, readDiscussedCounts, readLabels, readMessagesBetween, readThingMessages, toDiscussed, toLabelRows, type ThingMessagesOptions } from '@family-organizer/data/things/about';
import { readCalendar, toCalendar } from '@family-organizer/data/calendar/reads';
import { readChores, toChores } from '@family-organizer/data/powersync/chores';
import { readDistance, readOutline, toOutline } from '@family-organizer/data/things/filter';
import { readFound } from '@family-organizer/data/things/find';
import { toMessages } from '@family-organizer/data/messages/reads';
import type { TestDevice } from '@/test/utils/device';
import { household, type Household } from '@/test/utils/data-area';
import { choresSql } from '@/test/utils/chore-seed';
import { freezeTime, restoreTime } from '@/test/utils/fake-clock';
import { DANA, DISHES, ELI, FAY, LAUNDRY, seedFamily } from '@/test/utils/family-fixture';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';

// What is said about the things in the app, from sending it through the real routes to reading it on each person's
// device. Each device is given only what sync would send that person.

const dana: Principal = { type: 'parent', familyMemberId: DANA };
const eli: Principal = { type: 'kid', familyMemberId: ELI };
const fay: Principal = { type: 'kid', familyMemberId: FAY };

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [BIOLOGY, CHAPTER, LAB, SPELLING, PHOTO] = [id(50), id(51), id(52), id(53), id(54)];
const task = (which: string, name: string): Pointer => ({ address: `task:${which}` as Address, name, within: [`task:${CHAPTER}`, `series:${BIOLOGY}`, 'all:tasks'] });
const LAB_REPORT = task(LAB, 'Lab report');
const CELLS: Pointer = { address: `task_file:${PHOTO}`, name: 'cells.jpg', within: [`task:${LAB}`, ...LAB_REPORT.within] };

let server: TestDatabase;
let home: Household;
beforeEach(async () => {
    server = await createTestDatabase();
    await seedFamily(server);
    await server.sql.query(`INSERT INTO task_series (id, name) VALUES ($1, 'Biology')`, [BIOLOGY]);
    const add = (which: string, title: string, parent: string | null, order: number) =>
        server.sql.query(`INSERT INTO tasks (id, task_series_id, parent_task_id, title, sort_order) VALUES ($1, $2, $3, $4, $5)`, [which, BIOLOGY, parent, title, order]);
    await add(CHAPTER, 'Chapter 4', null, 1);
    await add(LAB, 'Lab report', CHAPTER, 2);
    await add(SPELLING, 'Spelling: 100% right', null, 3);
    await server.sql.query(`INSERT INTO task_attachments (id, task_id, name, type, url) VALUES ($1, $2, 'cells.jpg', 'image/jpeg', 'cells.jpg')`, [PHOTO, LAB]);
    home = household(() => server);
});
afterEach(async () => {
    await home.close();
    await server.close();
});

let minute = 0;
beforeEach(() => (minute = 0));
/** Says something as whoever's device is in use, a minute after the last. */
async function say(threadId: string, body: string, about: Pointer | null = null): Promise<string> {
    const { messageId } = await sendMessage({ threadId, body, about });
    minute += 1;
    await server.sql.query(`UPDATE messages SET created_at = $2 WHERE id = $1`, [messageId, new Date(Date.UTC(2026, 2, 9, 12, minute)).toISOString()]);
    return messageId;
}
/** What sync sends someone who is not a parent: only the threads they are in, with what was said there. */
async function syncAs(device: TestDevice, person: string, isParent: boolean) {
    await home.sync(device);
    if (isParent) return;
    const own = `SELECT thread_id FROM message_thread_members WHERE family_member_id = '${person}'`;
    await device.device.db.execute(`DELETE FROM messages WHERE thread_id NOT IN (${own})`);
    await device.device.db.execute(`DELETE FROM message_threads WHERE id NOT IN (${own})`);
}
const ALL: ThingMessagesOptions = { withInside: true, withOverseen: false, limit: 100 };
const aboutOn = async (device: TestDevice, address: string, me: string, options: Partial<ThingMessagesOptions> = {}) => {
    const { said, between, ...rest } = await readThingMessages(device.device.db, address, me, { ...ALL, ...options });
    return { ...rest, between, says: toMessages(said).map(({ body }) => body) };
};

describe('what is said about a thing', () => {
    it('shows on it for the people in the conversation, and nobody else', async () => {
        const elis = await home.deviceFor(eli, { online: true });
        const direct = await openThread({ threadType: 'direct', participantIds: [DANA] });
        await say(direct, 'Can we have pizza?');
        await say(direct, 'Do I draw what I see?', LAB_REPORT);
        const danas = await home.deviceFor(dana, { online: true });
        await say(direct, 'Draw what you see.', LAB_REPORT);
        const fays = await home.deviceFor(fay, { online: true });
        for (const [device, person] of [[elis, ELI], [danas, DANA], [fays, FAY]] as const) await syncAs(device, person, person === DANA);

        const both = { says: ['Do I draw what I see?', 'Draw what you see.'], total: 2, lastThreadId: direct };
        expect(await aboutOn(elis, `task:${LAB}`, ELI)).toMatchObject(both);
        expect(await aboutOn(danas, `task:${LAB}`, DANA)).toMatchObject(both);
        expect(await aboutOn(fays, `task:${LAB}`, FAY)).toMatchObject({ says: [], total: 0, lastThreadId: null });
        expect(await readDiscussedCounts(fays.device.db, FAY)).toEqual([]);
    });

    it('comes from every conversation someone is in, with what is in it, and with those a parent is not in only if asked', async () => {
        const elis = await home.deviceFor(eli, { online: true });
        const withDana = await openThread({ threadType: 'direct', participantIds: [DANA] });
        const withFay = await openThread({ threadType: 'direct', participantIds: [FAY] });
        await say(withDana, 'When is it due?', LAB_REPORT);
        await say(withFay, 'Look at this photo', CELLS);
        await say(withDana, 'Is Chapter 4 long?', { address: `task:${CHAPTER}`, name: 'Chapter 4', within: [`series:${BIOLOGY}`, 'all:tasks'] });
        await syncAs(elis, ELI, false);
        const danas = await home.deviceFor(dana, { online: true });

        expect(await aboutOn(elis, `task:${LAB}`, ELI)).toMatchObject({ says: ['When is it due?', 'Look at this photo'], total: 2, inside: 1, lastThreadId: withFay });
        expect(await aboutOn(elis, `task:${LAB}`, ELI, { withInside: false })).toMatchObject({ says: ['When is it due?'], total: 1, inside: 1 });
        expect(await aboutOn(elis, `task:${CHAPTER}`, ELI)).toMatchObject({ total: 3, inside: 2 });
        expect(await aboutOn(elis, 'all:tasks', ELI, { limit: 1 })).toMatchObject({ says: ['Is Chapter 4 long?'], total: 3, inside: 3 });
        expect(await aboutOn(elis, 'all:chores', ELI)).toMatchObject({ total: 0, lastThreadId: null });

        expect(await aboutOn(danas, `task:${LAB}`, DANA)).toMatchObject({ says: ['When is it due?'], overseen: 1, lastThreadId: withDana });
        expect(await aboutOn(danas, `task:${LAB}`, DANA, { withOverseen: true })).toMatchObject({ says: ['When is it due?', 'Look at this photo'], overseen: 1, lastThreadId: withDana });

        expect(Object.fromEntries(await readDiscussedCounts(elis.device.db, ELI))).toEqual({
            [`task:${LAB}`]: 2, [`task_file:${PHOTO}`]: 1, [`task:${CHAPTER}`]: 3, [`series:${BIOLOGY}`]: 3, 'all:tasks': 3,
        });
        // A parent's count is of their own conversations.
        expect(Object.fromEntries(await readDiscussedCounts(danas.device.db, DANA))[`task:${LAB}`]).toBe(1);
    });

    it('says how many messages about nothing were written in between, in the same conversation, and has them', async () => {
        const elis = await home.deviceFor(eli, { online: true });
        const withDana = await openThread({ threadType: 'direct', participantIds: [DANA] });
        const withFay = await openThread({ threadType: 'direct', participantIds: [FAY] });
        await say(withDana, 'Before');
        await say(withDana, 'one', LAB_REPORT);
        await say(withDana, 'Hold on');
        await say(withFay, 'from Fay', LAB_REPORT);
        await say(withDana, 'about spelling', task(SPELLING, 'Spelling'));
        await say(withDana, 'Back');
        const second = await say(withDana, 'two', LAB_REPORT);
        await say(withDana, 'After');
        await syncAs(elis, ELI, false);

        const { says, between } = await aboutOn(elis, `task:${LAB}`, ELI);
        expect(says).toEqual(['one', 'from Fay', 'two']);
        expect(Object.keys(between)).toEqual([second]);
        const [[, { count, after }]] = Object.entries(between);
        expect(count).toBe(2);
        const [{ created_at: before }] = await elis.rows(`SELECT created_at FROM messages WHERE id = ?`, [second]);
        expect(toMessages(await readMessagesBetween(elis.device.db, withDana, after, before)).map(({ body }) => body)).toEqual(['Hold on', 'Back']);
    });

    it('stays under what a deleted task was in, and leaves with a message that is deleted or pointed elsewhere', async () => {
        const elis = await home.deviceFor(eli, { online: true });
        const direct = await openThread({ threadType: 'direct', participantIds: [DANA] });
        const first = await say(direct, 'one', LAB_REPORT);
        await say(direct, 'two', LAB_REPORT);
        await server.sql.query(`DELETE FROM tasks WHERE id = $1`, [LAB]);
        await syncAs(elis, ELI, false);
        for (const address of [`task:${LAB}`, `task:${CHAPTER}`, `series:${BIOLOGY}`, 'all:tasks']) expect([address, (await aboutOn(elis, address, ELI)).says]).toEqual([address, ['one', 'two']]);

        await pointMessage(first, { address: 'all:chores', name: 'All chores', within: [] });
        await syncAs(elis, ELI, false);
        expect([(await aboutOn(elis, 'all:tasks', ELI)).says, (await aboutOn(elis, 'all:chores', ELI)).says]).toEqual([['two'], ['one']]);
        await removeMessage(first);
        await syncAs(elis, ELI, false);
        expect(await aboutOn(elis, 'all:chores', ELI)).toMatchObject({ says: [], total: 0, lastThreadId: null });
    });
});

it('knows what a conversation has been about, the latest first, and when all of it is about one thing', async () => {
    const elis = await home.deviceFor(eli, { online: true });
    const direct = await openThread({ threadType: 'direct', participantIds: [DANA] });
    const discussed = async () => {
        await home.sync(elis);
        const { lately, only } = toDiscussed(await readDiscussed(elis.device.db, direct));
        return [lately.map(({ name }) => name), only?.name ?? null];
    };
    expect(await discussed()).toEqual([[], null]);
    await say(direct, 'one', { ...LAB_REPORT, name: 'Lab' });
    await say(direct, 'two', LAB_REPORT);
    expect(await discussed()).toEqual([['Lab report'], 'Lab report']);
    await say(direct, 'three', task(SPELLING, 'Spelling'));
    expect(await discussed()).toEqual([['Spelling', 'Lab report'], null]);
    await say(direct, 'four', LAB_REPORT);
    await say(direct, 'and pizza?');
    expect(await discussed()).toEqual([['Lab report', 'Spelling'], null]);
});

it('finds series, tasks and files by their names, whatever else is in them', async () => {
    const elis = await home.deviceFor(eli);
    const found = async (words: string) => (await readFound(elis.device.db, words)).addresses;
    expect(await found('lab')).toEqual([`task:${LAB}`]);
    expect(await found('biolog')).toEqual([`series:${BIOLOGY}`]);
    expect(await found('cells')).toEqual([`task_file:${PHOTO}`]);
    expect(await found('100%')).toEqual([`task:${SPELLING}`]);
    expect(await found('0%_')).toEqual([]);
});

it('filters a conversation by what its messages are about, without what was deleted or only says what was done', async () => {
    const elis = await home.deviceFor(eli, { online: true });
    const thread = await openThread({ threadType: 'between', participantIds: [DANA] });
    const other = await openThread({ threadType: 'between', participantIds: [FAY] });
    const first = await say(thread, 'Hello');
    const asked = await say(thread, 'Do I draw what I see?', LAB_REPORT);
    await say(other, 'Have you done it?', LAB_REPORT);
    const mistaken = await say(thread, 'Never mind', LAB_REPORT);
    await removeMessage(mistaken);
    const cells = await say(thread, 'Like this?', CELLS);
    await syncAs(elis, ELI, false);
    const read = async (about: Address | null) => toOutline(await readOutline(elis.device.db, thread, about));

    const outline = await read(null);
    expect(outline.said.map(({ id }) => id)).toEqual([first, asked, cells]);
    expect(applyFilter(outline, filterOn(LAB_REPORT.address)).ids).toEqual([asked, cells]);
    expect(applyFilter(outline, { ...filterOn(LAB_REPORT.address), withInside: false }).ids).toEqual([asked]);

    // Something nobody has spoken of here can be asked about, and has its name.
    const spelling = applyFilter(await read(`task:${SPELLING}`), filterOn(`task:${SPELLING}`));
    expect([spelling.name, spelling.ids]).toEqual(['Spelling: 100% right', []]);

    // What was deleted still takes up its place in the conversation.
    expect(await readDistance(elis.device.db, thread, asked)).toBe(3);
    expect(await readDistance(elis.device.db, thread, id(999))).toBeNull();
});

describe('chores and events', () => {
    const [PORCH, WINDOWS, SOCCER, FINAL, DENTIST, OLD_DENTIST] = [60, 61, 70, 71, 72, 73].map(id) as [string, string, string, string, string, string];
    beforeEach(async () => {
        await server.sql.query(
            choresSql([
                { id: PORCH, title: 'Sweep the porch', startDate: '2026-03-02', rrule: 'FREQ=DAILY', people: [ELI, FAY], rotation: 'daily', columns: { hide_from_day_list: true } },
                { id: WINDOWS, title: 'Wash the windows', startDate: '2026-03-14', people: [FAY] },
            ])
        );
        const add = (which: string, title: string, first: string, after: string, more: Record<string, string> = {}) => {
            const columns = { id: which, title, start_date: first, end_date: after, ...more };
            return server.sql.query(`INSERT INTO calendar_items (${Object.keys(columns).join(', ')}) VALUES (${Object.keys(columns).map((_, index) => `$${index + 1}`).join(', ')})`, Object.values(columns));
        };
        await add(SOCCER, 'Soccer', '2026-03-07', '2026-03-08', { rrule: 'FREQ=WEEKLY' });
        await add(FINAL, 'Soccer final', '2026-03-15', '2026-03-16', { recurring_event_id: SOCCER, recurrence_id: '2026-03-14' });
        await add(DENTIST, 'Dentist', '2026-03-14', '2026-03-15');
        await add(OLD_DENTIST, 'Dentist', '2024-03-14', '2024-03-15');
        await server.sql.query(`INSERT INTO calendar_item_members (calendar_item_id, family_member_id) VALUES ($1, $2)`, [DENTIST, FAY]);
        const done = (chore: string, by: string, day: string, at: string | null) =>
            server.sql.query(`INSERT INTO chore_completions (id, chore_id, completed_by, date_due, completed_at) VALUES (gen_random_uuid(), $1, $2, $3, $4)`, [chore, by, day, at]);
        await done(DISHES, ELI, '2026-03-09', '2026-03-09T12:00:00Z');
        await done(DISHES, ELI, '2026-03-10', '2026-03-10T12:00:00Z');
        await done(DISHES, FAY, '2026-03-10', '2026-03-10T13:00:00Z');
        await done(LAUNDRY, FAY, '2026-03-09', '2026-03-09T12:00:00Z');
        await done(LAUNDRY, ELI, '2026-03-09', '2026-03-09T12:30:00Z');
        await done(LAUNDRY, ELI, '2026-03-10', null);
    });

    it('say on a label which day it is, whose turn, and whether it is done', async () => {
        const elis = await home.deviceFor(eli);
        const addresses: Address[] = [
            `chore_on:${DISHES}.2026-03-09`, `chore_on:${DISHES}.2026-03-10`, `chore_on:${LAUNDRY}.2026-03-09`, `chore_on:${LAUNDRY}.2026-03-10`,
            `chore_on:${PORCH}.2026-03-02`, `chore_on:${PORCH}.2026-03-03`, `chore_on:${WINDOWS}.2026-03-20`, `chore:${DISHES}`, `chore:${WINDOWS}`, `event_on:${SOCCER}.2026-03-14`, `event:${SOCCER}`,
        ];
        const labels = toLabelRows(await readLabels(elis.device.db, addresses));
        freezeTime('2026-03-09T18:00:00Z');
        try {
            expect(addresses.map((address) => describeThing({ address, name: '', within: [] }, labels)).map(({ name, under }) => `${name}: ${under}`)).toEqual([
                'Dishes: Mon, Mar 9 · Eli and Fay', 'Dishes: Tue, Mar 10 · Eli and Fay · Done', 'Laundry: Mon, Mar 9 · Done by Fay', 'Laundry: Tue, Mar 10 · Up for grabs',
                'Sweep the porch: Mon, Mar 2 · Eli', 'Sweep the porch: Tue, Mar 3 · Fay', 'Wash the windows: Fri, Mar 20', 'Dishes: Every time', 'Wash the windows: Sat, Mar 14 · Fay',
                'Soccer final: Sun, Mar 15', 'Soccer: Every week',
            ]);
        } finally {
            restoreTime();
        }
    });

    it('are found by their names, the events still to come first', async () => {
        const elis = await home.deviceFor(eli);
        const found = async (words: string) => (await readFound(elis.device.db, words)).addresses;
        expect(await found('dishes')).toEqual([`chore:${DISHES}`]);
        expect(await found('dentist')).toEqual([`event:${DENTIST}`, `event:${OLD_DENTIST}`]);
        expect(await found('soccer')).toEqual([`event_on:${SOCCER}.2026-03-14`, `event:${SOCCER}`]);
    });

    it('are offered on their day to whom they are for, without what a routine has folded away', async () => {
        const elis = await home.deviceFor(eli);
        const items: CalendarItem[] = toCalendar(await readCalendar(elis.device.db)).items;
        const chores = toChores(await readChores(elis.device.db));
        const names = (pointers: Pointer[]) => pointers.map(({ name }) => name);
        expect(eventsOnFor([ELI], '2026-03-21', items).map(({ address }) => address)).toEqual([`event_on:${SOCCER}.2026-03-21`]);
        expect(names(eventsOnFor([ELI], '2026-03-14', items))).toEqual([]);
        expect(names(eventsOnFor([ELI, FAY], '2026-03-14', items))).toEqual(['Dentist']);
        expect(eventsOnFor([ELI], '2026-03-15', items).map(({ address }) => address)).toEqual([`event_on:${SOCCER}.2026-03-14`]);

        expect(names(choresOnFor([ELI], '2026-03-14', chores, new Set()))).toEqual(['Dishes', 'Laundry', 'Sweep the porch']);
        expect(names(choresOnFor([FAY], '2026-03-14', chores, new Set([PORCH])))).toEqual(['Dishes', 'Laundry', 'Wash the windows']);
        expect(names(choresOnFor([DANA], '2026-03-14', chores, new Set()))).toEqual([]);
    });

    it('have what is said about one day under every time of it too, on the thing and in the filter', async () => {
        const elis = await home.deviceFor(eli, { online: true });
        const direct = await openThread({ threadType: 'direct', participantIds: [DANA] });
        const day = (date: string): Pointer => ({ address: `chore_on:${DISHES}.${date}`, name: 'Dishes', within: [`chore:${DISHES}`, 'all:chores'] });
        await say(direct, 'Can I do them later?', day('2026-03-09'));
        await say(direct, 'Nobody did them', day('2026-03-10'));
        await say(direct, 'Whose turn is it on Sundays?', { address: `chore:${DISHES}`, name: 'Dishes', within: ['all:chores'] });
        await syncAs(elis, ELI, false);

        expect(await aboutOn(elis, `chore_on:${DISHES}.2026-03-09`, ELI)).toMatchObject({ says: ['Can I do them later?'], total: 1, inside: 0 });
        expect(await aboutOn(elis, `chore:${DISHES}`, ELI)).toMatchObject({ total: 3, inside: 2 });
        expect(Object.fromEntries(await readDiscussedCounts(elis.device.db, ELI))).toEqual({ [`chore_on:${DISHES}.2026-03-09`]: 1, [`chore_on:${DISHES}.2026-03-10`]: 1, [`chore:${DISHES}`]: 3, 'all:chores': 3 });
        const outline = toOutline(await readOutline(elis.device.db, direct, `chore_on:${DISHES}.2026-03-10`));
        expect(applyFilter(outline, filterOn(`chore_on:${DISHES}.2026-03-10`)).lines[1]?.choices.map(({ name, count }) => [name, count])).toEqual([['Every time', 3], ['All chores', 3]]);
    });
});
