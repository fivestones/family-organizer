import React, { useMemo, useRef, useState } from 'react';
import { Modal, Text, View } from 'react-native';
import { dayName, eventToShow, useCalendar, wallClock } from '../../lib/data';
import { startsAt, eventTime } from '../calendar/calendar-data';
import { EventFacts } from '../calendar/EventDetail';
import { EventForm } from '../calendar/EventForm';
import { useCalendarSettings } from '../calendar/settings';
import { useSession } from '../session';
import { Button, useTaskStyles } from '../tasks/pieces';
import { useNow } from '../time';
import { ANY_WAY_UP } from '../turning';

/** An event on one of its dates, or for all of them the next one, as on the calendar's sheet. A parent can edit it. */
export function EventView({ id, day }) {
  const styles = useTaskStyles();
  const { family, frozen, member } = useSession();
  const { showBs, showGregorian } = useCalendarSettings();
  // The calendar is on this device's clock, as the times on it are.
  const today = wallClock(new Date(useNow(60_000))).day;
  const { items, tags } = useCalendar().data;
  const event = useMemo(() => eventToShow(items, id, day, today), [day, id, items, today]);
  // The form keeps the event it was opened on.
  const [form, setForm] = useState({ visible: false, opened: 0, event: null });
  const close = () => setForm((previous) => ({ ...previous, visible: false }));
  // A form with something in it asks before it goes.
  const leaving = useRef(null);
  if (!event?.shown) return null;
  const { series, shown } = event;

  return (
    <View testID="event-view" style={styles.card}>
      <Text style={styles.title}>{dayName(wallClock(startsAt(shown)).day, 'full', { today })}</Text>
      <Text style={styles.body}>{eventTime(shown, today)}</Text>
      <EventFacts event={shown} series={series.rrule ? series : null} />
      {member?.role === 'parent' ? <Button label="Edit event" disabled={frozen} onPress={() => setForm((previous) => ({ visible: true, opened: previous.opened + 1, event: shown }))} /> : null}
      <Modal visible={form.visible} animationType="slide" transparent onRequestClose={() => (leaving.current ?? close)()} presentationStyle="overFullScreen" supportedOrientations={ANY_WAY_UP}>
        {form.event ? (
          <EventForm
            key={form.opened}
            event={form.event}
            day={null}
            today={today}
            calendars={[...(showGregorian ? ['gregorian'] : []), ...(showBs ? ['nepali'] : [])]}
            items={items}
            knownTags={tags}
            family={family}
            memberId={member?.id}
            isPaused={frozen}
            leaving={leaving}
            onSaved={() => undefined}
            onClose={close}
          />
        ) : null}
      </Modal>
    </View>
  );
}
