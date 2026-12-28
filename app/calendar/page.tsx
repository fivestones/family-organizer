'use client';

import React from 'react';
import Calendar from '@/components/sync/calendar/Calendar';
import { OpenLinkedThreadButton } from '@/components/sync/messages/OpenLinkedThreadButton';

export default function CalendarPage() {
    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="themed-controls flex shrink-0 items-center justify-end px-4 pt-4">
                <OpenLinkedThreadButton linkedDomain="calendar" linkedEntityId="calendar-board" title="Family Calendar" />
            </div>
            <Calendar currentDate={new Date()} numWeeks={10} displayBS={true} className="min-h-0 flex-1" />
        </div>
    );
}
