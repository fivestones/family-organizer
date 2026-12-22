'use client';

import React, { useState } from 'react';
import { CalendarPlus, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { lastDayOff, useTimeOff, type TimeOff } from '@/lib/data';
import { useIsParent } from '../session';
import { useFamilyDay } from '../useFamilyDay';
import { TimeOffDialog } from './TimeOff';
import { daysOffText } from './time-off-text';

/** Someone's time away on their page in Settings, once or repeating, each of which opens to be changed. For parents. */
export default function TimeAway({ memberId, name }: { memberId: string; name: string }) {
    const isParent = useIsParent();
    const { today } = useFamilyDay();
    const { data, isLoading } = useTimeOff({ enabled: isParent });
    // An id, or nothing for a new one. Kept while the dialog closes.
    const [opened, setOpened] = useState<string | undefined>(undefined);
    const [isOpen, setIsOpen] = useState(false);
    if (!isParent) return null;

    const theirs = data.filter((entry) => entry.memberId === memberId);
    const isOver = (entry: TimeOff) => (lastDayOff(entry) ?? today) < today;
    const ahead = theirs.filter((entry) => !isOver(entry));
    const over = theirs.filter(isOver).reverse();
    const open = (id?: string) => {
        setOpened(id);
        setIsOpen(true);
    };
    const list = (entries: readonly TimeOff[]) => (
        <ul className="divide-y rounded-lg border">
            {entries.map((entry) => (
                <li key={entry.id}>
                    <button
                        type="button"
                        className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                        onClick={() => open(entry.id)}
                    >
                        <span className="min-w-0">
                            <span className="block font-medium">{daysOffText(entry, today)}</span>
                            <span className="block text-xs text-muted-foreground">{entry.everyChore ? 'All jobs' : entry.jobs.length === 1 ? '1 job' : `${entry.jobs.length} jobs`}</span>
                        </span>
                        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                    </button>
                </li>
            ))}
        </ul>
    );

    return (
        <section aria-label="Time away" className="space-y-3 rounded-lg border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">Time away</h3>
                <Button type="button" size="sm" variant="outline" onClick={() => open()}>
                    <CalendarPlus className="mr-2 h-4 w-4" />
                    Add time away
                </Button>
            </div>
            {ahead.length > 0 ? list(ahead) : isLoading ? null : <p className="text-sm text-muted-foreground">{name} has no time away planned.</p>}
            {over.length > 0 ? (
                <details className="text-sm">
                    <summary className="cursor-pointer text-muted-foreground">Earlier ({over.length})</summary>
                    <div className="mt-2">{list(over)}</div>
                </details>
            ) : null}
            <TimeOffDialog key={opened ?? 'new'} memberId={memberId} timeOffId={opened} open={isOpen} onOpenChange={setIsOpen} />
        </section>
    );
}
