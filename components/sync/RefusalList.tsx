'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { dayName } from '@/lib/data';
import { DeclinedNote, useDeclinedChanges, useDeclinedWords } from './declined';

// Long enough for a page to draw its rows, so that nothing appears up here only to move down to one.
const WAIT_MS = 600;

/** Above whichever page is open: the declined changes that no chore's row has told yet, with the way to a chore's row. */
export function RefusalList() {
    const { refusals, told, show } = useDeclinedChanges();
    const { today } = useDeclinedWords();
    const untoldIds = refusals.flatMap((refusal) => (told.has(refusal.id) ? [] : refusal.id)).join(' ');
    const [settled, setSettled] = useState('');
    useEffect(() => {
        const timer = window.setTimeout(() => setSettled(untoldIds), WAIT_MS);
        return () => window.clearTimeout(timer);
    }, [untoldIds]);
    const untold = refusals.filter((refusal) => !told.has(refusal.id) && settled.includes(refusal.id));
    if (untold.length === 0) return null;

    return (
        <section aria-label="Declined changes" className="space-y-2" data-testid="refusals">
            {untold.map((refusal) => {
                const { checkoff } = refusal;
                const which = checkoff && [checkoff.title ?? 'A chore', checkoff.day !== today && dayName(checkoff.day, 'short', { today })].filter(Boolean).join(', ');
                return (
                    <DeclinedNote key={refusal.id} refusals={[refusal]} title={which ? `${which}: ` : undefined}>
                        {checkoff ? (
                            <Button variant="outline" size="sm" className="h-8 shrink-0 border-amber-300 bg-transparent px-3 text-amber-950 hover:bg-amber-100 sm:-my-1" onClick={() => show(refusal)}>
                                Show it
                            </Button>
                        ) : null}
                    </DeclinedNote>
                );
            })}
        </section>
    );
}
