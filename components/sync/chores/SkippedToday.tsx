'use client';

import React, { useMemo, useState } from 'react';
import { CalendarX2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { assignmentOn, canPutBack, isDone, putBackChores, skippedOn, type Chore, type ChoreCompletion, type Day, type FamilyMember } from '@/lib/data';
import { useIsParent } from '../session';
import { movedText, onDay } from './skip-jobs';

interface SkippedTodayProps {
    chores: readonly Chore[];
    completions: readonly ChoreCompletion[];
    family: readonly FamilyMember[];
    day: Day;
    today: Day;
    /** Whose list is on the screen, or `All`. */
    memberId: string;
}

/** What a parent has called off for the day on the screen, so that nobody wonders where a chore went. A parent can put it back. */
export default function SkippedToday({ chores, completions, family, day, today, memberId }: SkippedTodayProps) {
    const isParent = useIsParent();
    const [isOpen, setIsOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const nameOf = useMemo(() => {
        const names = new Map(family.map((member) => [member.id, member.name || 'someone']));
        return (id: string) => names.get(id) ?? 'someone';
    }, [family]);
    const skipped = useMemo(
        () =>
            skippedOn(chores, day)
                .map((chore) => ({
                    chore,
                    people: assignmentOn(chore, day).people,
                    reason: chore.skips?.find((skip) => skip.day === day)?.reason ?? null,
                    moved: movedText(chore, day, today, nameOf),
                    canPutBack: canPutBack(chore, day, today),
                    // Checked off on a device that had not heard yet.
                    doneBy: completions.filter((completion) => completion.choreId === chore.id && completion.dateDue === day && isDone(completion)).map((completion) => completion.completedBy),
                }))
                .filter(({ people }) => memberId === 'All' || people.includes(memberId)),
        [chores, completions, day, today, memberId, nameOf]
    );
    if (skipped.length === 0) return null;

    const reasons = Array.from(new Set(skipped.map((each) => each.reason)));
    const shared = reasons.length === 1 ? reasons[0] : null;
    const restorable = skipped.filter((each) => each.canPutBack);
    const putBack = async (ids: readonly string[]) => {
        setBusy(true);
        setError('');
        try {
            await putBackChores(ids, day, today);
        } catch (problem) {
            setError(problem instanceof Error ? problem.message : 'It could not be put back.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <section aria-label="Skipped chores" className="rounded-xl border bg-card px-3 py-2 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex min-w-0 items-center gap-2">
                    <CalendarX2 className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="min-w-0">
                        <span className="font-semibold">
                            {skipped.length === 1 ? skipped[0]!.chore.title : `${skipped.length} chores`} {day < today ? (skipped.length === 1 ? 'was' : 'were') : skipped.length === 1 ? 'is' : 'are'} off {onDay(day, today)}
                        </span>
                        {shared ? <span className="text-muted-foreground"> · {shared}</span> : null}
                    </span>
                </p>
                <Button size="sm" variant="ghost" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>
                    {isOpen ? 'Hide' : 'Show'}
                </Button>
            </div>
            {isOpen ? (
                <>
                    <ul className="mt-1 max-h-60 divide-y overflow-y-auto border-t">
                        {skipped.map(({ chore, people, reason, moved, canPutBack: canReturn, doneBy }) => (
                            <li key={chore.id} className="flex items-start justify-between gap-3 py-2">
                                <span className="min-w-0">
                                    {chore.title}
                                    {people.length > 0 ? <span className="text-muted-foreground"> · {people.map(nameOf).join(', ')}</span> : null}
                                    {reason && !shared ? <span className="block text-xs text-muted-foreground">{reason}</span> : null}
                                    {moved ? <span className="block text-xs text-muted-foreground">{moved}</span> : null}
                                    {doneBy.length > 0 ? <span className="block text-xs font-medium text-amber-800">{doneBy.map(nameOf).join(', ')} had already done it.</span> : null}
                                </span>
                                {isParent && canReturn ? (
                                    <Button size="sm" variant="outline" className="shrink-0" disabled={busy} aria-label={`Put back ${chore.title}`} onClick={() => void putBack([chore.id])}>
                                        Put back
                                    </Button>
                                ) : null}
                            </li>
                        ))}
                    </ul>
                    {isParent && restorable.length > 1 ? (
                        <div className="flex justify-end border-t pt-2">
                            <Button size="sm" variant="outline" disabled={busy} onClick={() => void putBack(restorable.map(({ chore }) => chore.id))}>
                                Put all {restorable.length} back
                            </Button>
                        </div>
                    ) : null}
                </>
            ) : null}
            {error ? (
                <p role="alert" className="mt-1 text-destructive">
                    {error}
                </p>
            ) : null}
        </section>
    );
}
