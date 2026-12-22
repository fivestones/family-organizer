'use client';

import React, { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { assignmentOn, dayName, dayToDate, occurrencesBetween, type Chore, type Day } from '@/lib/data';
import { TimeOffDialog } from './TimeOff';

/**
 * One line, for a parent, about jobs that someone was to do on a day with everyone who could away. A job a parent chose
 * to skip is not one of them. The button opens the time off that leaves the first of them undone.
 */
export default function NobodyToday({ chores, day, today }: { chores: readonly Chore[]; day: Day; today: Day }) {
    const [changing, setChanging] = useState<string | null>(null);
    const jobs = useMemo(() => {
        const date = dayToDate(day);
        return chores.flatMap((chore) => {
            if (!chore.timeOff?.length || occurrencesBetween(chore, date, date).length === 0) return [];
            const { unfilled } = assignmentOn(chore, day);
            return unfilled ? [{ id: chore.id, title: chore.title, timeOffId: unfilled.id }] : [];
        });
    }, [chores, day]);

    return (
        <>
            {jobs.length > 0 ? (
                <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
                    <p className="min-w-0">
                        <span className="font-semibold">
                            {jobs.length} {jobs.length === 1 ? 'job has' : 'jobs have'} no one {day === today ? 'today' : `on ${dayName(day, 'short', { today })}`}
                        </span>
                        <span className="block truncate text-xs">{jobs.map((job) => job.title).join(', ')}</span>
                    </p>
                    <Button size="sm" variant="outline" onClick={() => setChanging(jobs[0]!.timeOffId)}>
                        Choose who covers
                    </Button>
                </div>
            ) : null}
            {/* Kept while it is open, since saving leaves the day with nothing to say. */}
            <TimeOffDialog key={changing ?? ''} timeOffId={changing ?? undefined} open={changing !== null} onOpenChange={(open) => !open && setChanging(null)} />
        </>
    );
}
