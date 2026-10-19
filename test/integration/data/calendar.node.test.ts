import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { changeCalendar, type Principal } from '@family-organizer/data';
import { readCalendar, toCalendar } from '@family-organizer/data/calendar/reads';
import { WriteRefusedError } from '@family-organizer/data/powersync/mutate';
import type { TestDevice } from '@/test/utils/device';
import { household, type Household } from '@/test/utils/data-area';
import { DANA, ELI, FAY, seedFamily } from '@/test/utils/family-fixture';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';

// The calendar on a device: what a parent changes is made in one transaction with its history, reaches the
// server, and reads back in the calendar's own terms.

const parent: Principal = { type: 'parent', familyMemberId: DANA };
const eli: Principal = { type: 'kid', familyMemberId: ELI };
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const PICNIC = id(201);
const LESSON = id(202);
const OCCURRENCE = id(203);
const OUTDOORS = id(301);

let server: TestDatabase;
let home: Household;
beforeEach(async () => {
    server = await createTestDatabase();
    await seedFamily(server);
    home = household(() => server);
});
afterEach(async () => {
    await home.close();
    await server.close();
});

const onServer = async <Row = Record<string, any>>(text: string, params: unknown[] = []) => (await server.sql.query<Row>(text, params as any[])).rows;
const calendarOn = async (device: TestDevice) => toCalendar(await readCalendar(device.device.db));

describe('the calendar', () => {
    it('takes an all-day event for two people with a new tag, with its history, and reads it back', async () => {
        const device = await home.deviceFor(parent);
        await changeCalendar(
            [
                { type: 'saveTag', id: OUTDOORS, name: 'Outdoors' },
                { type: 'save', id: PICNIC, fields: { title: 'Picnic', isAllDay: true, startDate: '2026-03-14', endDate: '2026-03-16', description: '' }, memberIds: [FAY, ELI], tagIds: [OUTDOORS] },
            ],
            { actionType: 'calendar_event_created', summary: 'Created event', calendarItemId: PICNIC, affectedMemberIds: [ELI, FAY] }
        );

        const [picnic] = (await calendarOn(device)).items;
        expect(picnic).toMatchObject({ id: PICNIC, title: 'Picnic', isAllDay: true, startDate: '2026-03-14', endDate: '2026-03-16', description: null, rdates: [], sequence: 0 });
        expect(picnic?.pertainsTo.map((member) => member.id)).toEqual([ELI, FAY]);
        expect(picnic?.tags.map((tag) => tag.name)).toEqual(['Outdoors']);

        expect(await home.sync(device)).toEqual([{ ok: true }]);
        expect(await onServer(`SELECT title, start_date::text, end_date::text, starts_at FROM calendar_items`)).toEqual([{ title: 'Picnic', start_date: '2026-03-14', end_date: '2026-03-16', starts_at: null }]);
        expect(await onServer(`SELECT count(*)::int AS n FROM calendar_item_members WHERE calendar_item_id = $1`, [PICNIC])).toEqual([{ n: 2 }]);
        expect(await onServer(`SELECT domain, action_type, calendar_item_id, actor_id FROM history_events`)).toEqual([{ domain: 'calendar', action_type: 'calendar_event_created', calendar_item_id: PICNIC, actor_id: DANA }]);
    });

    it('changes only what it is given, and makes whom an event is for exactly who is named', async () => {
        const device = await home.deviceFor(parent);
        await changeCalendar([{ type: 'save', id: LESSON, fields: { title: 'Lesson', isAllDay: false, startDate: '2026-03-10T15:00:00.000Z', endDate: '2026-03-10T16:00:00.000Z', timeZone: 'Asia/Kathmandu' }, memberIds: [ELI] }]);
        await changeCalendar([{ type: 'save', id: LESSON, fields: { title: 'Piano lesson', sequence: 1 }, memberIds: [FAY] }]);

        const [lesson] = (await calendarOn(device)).items;
        expect(lesson).toMatchObject({ title: 'Piano lesson', isAllDay: false, startDate: '2026-03-10T15:00:00.000Z', endDate: '2026-03-10T16:00:00.000Z', timeZone: 'Asia/Kathmandu', sequence: 1 });
        expect(lesson?.pertainsTo.map((member) => member.id)).toEqual([FAY]);
        await home.sync(device);
        expect(await onServer(`SELECT family_member_id FROM calendar_item_members`)).toEqual([{ family_member_id: FAY }]);
    });

    it('keeps a repeating event and an occurrence changed from it, and removes the occurrence with the event', async () => {
        const device = await home.deviceFor(parent);
        await changeCalendar([
            { type: 'save', id: LESSON, fields: { title: 'Lesson', isAllDay: true, startDate: '2026-03-02', endDate: '2026-03-03', rrule: 'RRULE:FREQ=WEEKLY', exdates: ['2026-03-16'], xProps: { recurrenceExceptionRows: [] } } },
            { type: 'save', id: OCCURRENCE, fields: { title: 'Lesson, moved', isAllDay: true, startDate: '2026-03-10', endDate: '2026-03-11', recurringEventId: LESSON, recurrenceId: '2026-03-09' }, memberIds: [ELI] },
        ]);
        const items = (await calendarOn(device)).items;
        expect(items.find((item) => item.id === LESSON)).toMatchObject({ rrule: 'FREQ=WEEKLY', exdates: ['2026-03-16'], xProps: { recurrenceExceptionRows: [] } });
        expect(items.find((item) => item.id === OCCURRENCE)).toMatchObject({ recurringEventId: LESSON, recurrenceId: '2026-03-09' });
        await home.sync(device);

        await changeCalendar([{ type: 'remove', id: LESSON }], { actionType: 'calendar_event_deleted', summary: 'Deleted all events in series', calendarItemId: LESSON });
        expect((await calendarOn(device)).items).toEqual([]);
        expect(await home.sync(device)).toEqual([{ ok: true }]);
        expect(await onServer(`SELECT count(*)::int AS n FROM calendar_items`)).toEqual([{ n: 0 }]);
        expect(await onServer(`SELECT count(*)::int AS n FROM calendar_item_members`)).toEqual([{ n: 0 }]);
        expect(await onServer(`SELECT action_type, calendar_item_id FROM history_events`)).toEqual([{ action_type: 'calendar_event_deleted', calendar_item_id: LESSON }]);
    });

    it('is a parent\'s to change', async () => {
        await home.deviceFor(eli);
        await expect(changeCalendar([{ type: 'save', id: PICNIC, fields: { title: 'Mine', isAllDay: true, startDate: '2026-03-14', endDate: '2026-03-15' } }])).rejects.toBeInstanceOf(WriteRefusedError);
    });
});
