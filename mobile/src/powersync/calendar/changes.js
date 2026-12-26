import { buildCalendarHistoryMetadata, buildCalendarHistorySnapshot } from '../../../../lib/calendar-history';
import { changeCalendar, changeEvent, newId, removeEvent } from '../../lib/data';

// What a parent does to the calendar, with the line the family's history has about it. `event` is the date someone
// opened or dragged, `items` every event there is, and `scope` which dates a change to a repeating one is for.

const titled = (title) => `"${title || 'Untitled event'}"`;
const idsOf = (people) => people.map((person) => person.id);

function historyOf({ actionType, summary, itemId, title, people, before, after, scope }) {
  return {
    actionType,
    summary,
    calendarItemId: itemId,
    affectedMemberIds: people,
    metadata: buildCalendarHistoryMetadata({
      title: title || 'Untitled event',
      before: buildCalendarHistorySnapshot(before),
      after: buildCalendarHistorySnapshot(after),
      extra: { scope: scope || 'single', ...(scope && { recurring: true }) },
    }),
  };
}

/** Makes an event for the people in `memberIds`, or for everyone if that is empty. `tags` are made first where nobody has used them yet. */
export async function addEvent({ fields, memberIds, tags }) {
  const itemId = newId();
  const now = new Date().toISOString();
  const { tagIds, changes } = settleTags(tags);
  await changeCalendar(
    [...changes, { type: 'save', id: itemId, fields: { uid: itemId, dtStamp: now, lastModified: now, ...fields }, memberIds, tagIds }],
    historyOf({ actionType: 'calendar_event_created', summary: `Created event ${titled(fields.title)}`, itemId, title: fields.title, people: memberIds, after: fields })
  );
}

export async function saveEvent({ event, items, scope, fields, memberIds, tags }) {
  const { tagIds, changes: made } = settleTags(tags);
  const { itemId, changes } = changeEvent(event, items, scope, { fields, memberIds, tagIds });
  await changeCalendar(
    [...made, ...changes],
    historyOf({
      actionType: 'calendar_event_updated',
      summary: `${scope === 'following' ? 'Updated following events for' : 'Updated event'} ${titled(fields.title)}`,
      itemId,
      title: fields.title,
      people: memberIds,
      before: event,
      after: { ...event, ...fields },
      scope,
    })
  );
}

/** `dates` is when it now starts and ends. */
export async function moveEvent({ event, items, scope, dates }) {
  const { itemId, changes } = changeEvent(event, items, scope, { fields: dates });
  const of = titled(event.title);
  const summary = { single: `Moved occurrence of ${of}`, following: `Moved following events in ${of} series`, all: `Moved all events in ${of} series` };
  await changeCalendar(
    changes,
    historyOf({
      actionType: 'calendar_event_moved',
      summary: summary[scope] || `Moved event ${of}`,
      itemId,
      title: event.title,
      people: idsOf(event.pertainsTo),
      before: event,
      after: { ...event, ...dates },
      scope,
    })
  );
}

export async function deleteEvent({ event, items, scope }) {
  const { itemId, changes } = removeEvent(event, items, scope);
  const of = titled(event.title);
  const summary = { single: `Deleted occurrence of ${of}`, following: `Deleted following events in ${of} series`, all: `Deleted all events in ${of} series` };
  await changeCalendar(
    changes,
    historyOf({ actionType: 'calendar_event_deleted', summary: summary[scope] || `Deleted event ${of}`, itemId, title: event.title, people: idsOf(event.pertainsTo), before: event, scope })
  );
}

/** The tags' ids, and what makes the new ones. A tag without an id is new. */
function settleTags(tags) {
  const settled = tags.map((tag) => ({ ...tag, isNew: !tag.id, id: tag.id || newId() }));
  return { tagIds: settled.map((tag) => tag.id), changes: settled.filter((tag) => tag.isNew).map(({ id, name }) => ({ type: 'saveTag', id, name })) };
}
