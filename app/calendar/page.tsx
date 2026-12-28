'use client';

import React from 'react';
import { useSearchParams } from 'next/navigation';
import Calendar from '@/components/sync/calendar/Calendar';
import { DiscussThis } from '@/components/sync/things/DiscussThis';
import { pointerToPage } from '@/lib/data';

export default function CalendarPage() {
    const params = useSearchParams();
    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="themed-controls flex shrink-0 items-center justify-end px-4 pt-4">
                <DiscussThis pointer={pointerToPage('calendar')} />
            </div>
            <Calendar currentDate={new Date()} numWeeks={10} displayBS={true} arrivingAt={params?.get('at')} className="min-h-0 flex-1" />
        </div>
    );
}
