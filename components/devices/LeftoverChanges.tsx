'use client';

import { useEffect, useState } from 'react';
import { ChevronDown, TriangleAlert } from 'lucide-react';
import { leftOver, type JournalLine } from '@family-organizer/data/session/journal';
import { Button } from '@/components/ui/button';
import { momentName } from '@/lib/data';
import { deviceJournal } from '@/lib/device-journal';
import { cn } from '@/lib/utils';

/**
 * Changes made on this device that never reached the family: turned down after the screen had said they were kept, or
 * still waiting when the family's data moved. They are shown so that they can be made again, and then forgotten.
 */
export function LeftoverChanges({ onInstant, nameOf, className }: { onInstant: boolean; nameOf: (familyMemberId: string) => string | undefined; className?: string }) {
    const [lines, setLines] = useState<JournalLine[]>([]);
    const [open, setOpen] = useState(false);

    useEffect(() => {
        const read = () => setLines(leftOver(deviceJournal.lines(), onInstant));
        read();
        return deviceJournal.subscribe(read);
    }, [onInstant]);

    if (lines.length === 0) return null;
    const one = lines.length === 1;
    return (
        <section className={cn('rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950', className)} data-testid="leftover-changes">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex min-w-0 flex-1 basis-64 items-start gap-2">
                    <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                    <span>
                        {one ? 'A change' : `${lines.length} changes`} made on this device may not have been saved. Check {one ? 'it, and make it' : 'them, and make them'} again if {one ? 'it is' : 'they are'} missing.
                    </span>
                </p>
                <div className="flex gap-2">
                    <Button variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen((shown) => !shown)}>
                        {open ? 'Hide' : 'Show'}
                        <ChevronDown className={cn('ml-1 h-4 w-4 transition-transform', open && 'rotate-180')} aria-hidden />
                    </Button>
                    {/* Only once they have been seen: this is the last place they are written down. */}
                    {open ? (
                        <Button variant="outline" size="sm" onClick={() => lines.forEach(({ id }) => deviceJournal.cross(id))}>
                            Got it
                        </Button>
                    ) : null}
                </div>
            </div>
            {open ? (
                <ul className="mt-3 space-y-2 border-t border-amber-200 pt-3">
                    {lines.map((line) => (
                        <li key={line.id}>
                            <p className="font-medium">{line.what}</p>
                            <p className="text-amber-900/80">{[line.by ? nameOf(line.by) : null, momentName(line.at, 'full')].filter(Boolean).join(' · ')}</p>
                        </li>
                    ))}
                </ul>
            ) : null}
        </section>
    );
}
