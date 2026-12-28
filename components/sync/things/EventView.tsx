'use client';

import { useMemo, useState } from 'react';
import { parseISO } from 'date-fns';
import { EventBadges, EventFacts, useEventDetails } from '@/components/CalendarEventDetailDialog';
import type { CalendarItem as DrawnEvent } from '@/components/DraggableCalendarEvent';
import AddEventForm from '@/components/sync/calendar/AddEvent';
import { useIsParent } from '@/components/sync/session';
import { useFamilyDay } from '@/components/sync/useFamilyDay';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { daysOfEvent, eventToShow, makeEdit, useCalendar, type CalendarItem, type Day } from '@/lib/data';

/** An event as its own details have it, on one of its dates or for all of them, which shows the next one. */
export function EventView({ id, day }: { id: string; day?: Day }) {
    const { today } = useFamilyDay();
    const { items } = useCalendar().data;
    const event = useMemo(() => eventToShow(items, id, day, today), [day, id, items, today]);
    return event?.shown ? <Shown event={{ ...event.shown, __masterEvent: event.series } as unknown as DrawnEvent} items={items} /> : null;
}

function Shown({ event, items }: { event: DrawnEvent; items: readonly CalendarItem[] }) {
    const isParent = useIsParent();
    const detail = useEventDetails(event);
    const [isEditing, setEditing] = useState(false);
    const close = () => setEditing(false);
    return (
        <div data-testid="event-view" className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <EventBadges event={event} detail={detail} />
                {isParent ? (
                    <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
                        Edit Event
                    </Button>
                ) : null}
            </div>
            <EventFacts event={event} detail={detail} isNarrow />
            <Dialog open={isEditing} onOpenChange={setEditing}>
                <DialogContent>
                    <DialogTitle className="sr-only">Edit calendar event</DialogTitle>
                    <AddEventForm selectedDate={parseISO(daysOfEvent(event)[0])} selectedEvent={event} storedItems={items} onClose={close} onMake={makeEdit} />
                </DialogContent>
            </Dialog>
        </div>
    );
}
