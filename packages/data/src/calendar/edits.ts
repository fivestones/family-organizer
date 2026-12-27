import { newId } from '../powersync/current';
import { changeEvent, patternFor, removeEvent, type DateScope, type Repeats } from './series';
import type { CalendarChange, CalendarItem, CalendarItemFields } from './types';
import { changeCalendar, type CalendarHistory } from './writes';

// What a parent does to the calendar, with the line the family's history has about it. `event` is the date someone
// opened or dragged, `items` every event there is, and `scope` which dates a change to a repeating one is for.

/** A tag as a form has it. One nobody has used yet has no id, and is made. */
export interface ChosenTag {
    id?: string;
    name: string;
}

/** One thing done to the calendar: the changes it comes to, and what the history says of it. */
export interface CalendarEdit {
    changes: CalendarChange[];
    history: CalendarHistory;
}

export interface EventForm {
    fields: CalendarItemFields;
    repeats?: Repeats;
    /** Whom it is for. Nobody named means everyone. */
    memberIds: readonly string[];
    tags: readonly ChosenTag[];
}
interface Which {
    event: CalendarItem;
    items: readonly CalendarItem[];
    scope: DateScope | null;
}

const titled = (title: string | undefined) => `"${title || 'Untitled event'}"`;
const idsOf = (people: ReadonlyArray<{ id: string }>) => people.map((person) => person.id);

/** When an event is, as the history keeps it. */
function snapshotOf(item: CalendarItemFields | null) {
    return item?.startDate && item.endDate ? { startDate: item.startDate, endDate: item.endDate, isAllDay: item.isAllDay ?? false, timeZone: item.timeZone || null } : null;
}

interface Entry {
    actionType: 'calendar_event_created' | 'calendar_event_updated' | 'calendar_event_moved' | 'calendar_event_resized' | 'calendar_event_deleted';
    summary: string;
    itemId: string;
    title: string | undefined;
    people: readonly string[];
    before?: CalendarItemFields;
    after?: CalendarItemFields;
    scope?: DateScope | null;
}
const entryOf = ({ actionType, summary, itemId, title, people, before, after, scope }: Entry): CalendarHistory => ({
    actionType,
    summary,
    calendarItemId: itemId,
    affectedMemberIds: people,
    metadata: {
        scope: scope ?? 'single',
        ...(scope && { recurring: true }),
        title: title || 'Untitled event',
        calendarHistory: { before: snapshotOf(before ?? null), after: snapshotOf(after ?? null) },
    },
});

/** The tags' ids, and what makes the new ones. */
function settleTags(tags: readonly ChosenTag[]): { tagIds: string[]; changes: CalendarChange[] } {
    const settled = tags.map(({ id, name }) => ({ name, isNew: !id, id: id || newId() }));
    return { tagIds: settled.map(({ id }) => id), changes: settled.filter(({ isNew }) => isNew).map(({ id, name }) => ({ type: 'saveTag', id, name })) };
}

export function eventAdded({ fields, repeats, memberIds, tags }: EventForm): CalendarEdit {
    const itemId = newId();
    const now = new Date().toISOString();
    const { tagIds, changes } = settleTags(tags);
    return {
        changes: [...changes, { type: 'save', id: itemId, fields: { uid: itemId, dtStamp: now, lastModified: now, ...fields, ...(repeats && patternFor(repeats)) }, memberIds, tagIds }],
        history: entryOf({ actionType: 'calendar_event_created', summary: `Created event ${titled(fields.title)}`, itemId, title: fields.title, people: memberIds, after: fields }),
    };
}

export function eventSaved({ event, items, scope, fields, repeats, memberIds, tags }: Which & EventForm): CalendarEdit {
    const { tagIds, changes: made } = settleTags(tags);
    const { itemId, changes } = changeEvent(event, items, scope, { fields, repeats, memberIds, tagIds });
    return {
        changes: [...made, ...changes],
        history: entryOf({
            actionType: 'calendar_event_updated',
            summary: `${scope === 'following' ? 'Updated following events for' : 'Updated event'} ${titled(fields.title)}`,
            itemId,
            title: fields.title,
            people: memberIds,
            before: event,
            after: { ...event, ...fields },
            scope,
        }),
    };
}

/** `dates` is when it now starts and ends. */
export function eventMoved({ event, items, scope, dates }: Which & { dates: CalendarItemFields }): CalendarEdit {
    const { itemId, changes } = changeEvent(event, items, scope, { fields: dates });
    const isResize = !event.isAllDay && lengthOf(event) !== lengthOf({ ...event, ...dates });
    return {
        changes,
        history: entryOf({
            actionType: isResize ? 'calendar_event_resized' : 'calendar_event_moved',
            summary: summaryOf(isResize ? 'Resized' : 'Moved', event, scope),
            itemId,
            title: event.title,
            people: idsOf(event.pertainsTo),
            before: event,
            after: { ...event, ...dates },
            scope,
        }),
    };
}
const lengthOf = ({ startDate, endDate }: Pick<CalendarItem, 'startDate' | 'endDate'>) => new Date(endDate).getTime() - new Date(startDate).getTime();

export function eventDeleted({ event, items, scope }: Which): CalendarEdit {
    const { itemId, changes } = removeEvent(event, items, scope);
    return { changes, history: entryOf({ actionType: 'calendar_event_deleted', summary: summaryOf('Deleted', event, scope), itemId, title: event.title, people: idsOf(event.pertainsTo), before: event, scope }) };
}

function summaryOf(done: string, { title }: CalendarItem, scope: DateScope | null): string {
    const of = titled(title);
    if (scope === 'single') return `${done} occurrence of ${of}`;
    if (scope === 'following') return `${done} following events in ${of} series`;
    if (scope === 'all') return `${done} all events in ${of} series`;
    return `${done} event ${of}`;
}

/** Does it, all at once. */
export const makeEdit = ({ changes, history }: CalendarEdit): Promise<void> => changeCalendar(changes, history);
