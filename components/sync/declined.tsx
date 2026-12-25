'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { declinedByPerson, declinedReason, declinedTitle, dismissRefusal, useRefusals, type Day, type Refusal } from '@/lib/data';
import { cn } from '@/lib/utils';
import { useCheckingOff } from './auth/CheckingOff';
import { useCurrentMember } from './session';
import { useFamilyDay } from './useFamilyDay';

// Changes this device showed as done that the server then declined. The device has already put itself right, and this is
// how the person who made the change finds out. A declined checkoff is told on the chore's own row. Until that has been
// on the screen, and for every other change, it is told above the page (RefusalList.tsx).

interface DeclinedChanges {
    refusals: readonly Refusal[];
    /** Those whose own row has told them. */
    told: ReadonlySet<string>;
    /** The one whose row a page of chores should open, after someone asked for it. */
    wanted: Refusal | null;
    found: () => void;
    /** Brings a declined checkoff's row into view, on the chores page if it isn't on this one. */
    show: (refusal: Refusal) => void;
    /** Says that a row now tells this one, and returns how to say that it no longer does. */
    place: (refusalId: string, element: HTMLElement) => () => void;
}

const DeclinedContext = createContext<DeclinedChanges>({ refusals: [], told: new Set(), wanted: null, found: () => undefined, show: () => undefined, place: () => () => undefined });

export const useDeclinedChanges = () => useContext(DeclinedContext);

const bringIntoView = (element: HTMLElement) => element.scrollIntoView({ block: 'center', behavior: 'smooth' });

export function DeclinedProvider({ children }: { children: ReactNode }) {
    const router = useRouter();
    const { data: refusals } = useRefusals();
    const [told, setTold] = useState<ReadonlySet<string>>(new Set());
    const [wanted, setWanted] = useState<Refusal | null>(null);
    const rows = useRef(new Map<string, HTMLElement>());
    const goingTo = useRef<string | null>(null);

    const found = useCallback(() => setWanted(null), []);
    const show = useCallback(
        (refusal: Refusal) => {
            const row = rows.current.get(refusal.id);
            if (row) return bringIntoView(row);
            goingTo.current = refusal.id;
            setWanted(refusal);
            router.push('/chores');
        },
        [router]
    );
    const place = useCallback((refusalId: string, element: HTMLElement) => {
        rows.current.set(refusalId, element);
        if (goingTo.current === refusalId) {
            goingTo.current = null;
            requestAnimationFrame(() => bringIntoView(element));
        }
        // Once it has been seen it stays told, wherever the page is scrolled to next.
        const tell = () => setTold((before) => new Set(before).add(refusalId));
        const observer =
            typeof IntersectionObserver === 'undefined'
                ? null
                : new IntersectionObserver((entries) => {
                      if (!entries.some((entry) => entry.isIntersecting)) return;
                      tell();
                      observer?.disconnect();
                  });
        if (observer) observer.observe(element);
        else tell();
        return () => {
            observer?.disconnect();
            rows.current.delete(refusalId);
            setTold((before) => new Set(Array.from(before).filter((id) => id !== refusalId)));
        };
    }, []);

    const value = useMemo(() => ({ refusals, told, wanted, found, show, place }), [refusals, told, wanted, found, show, place]);
    return <DeclinedContext.Provider value={value}>{children}</DeclinedContext.Provider>;
}

/** What was declined and why, to whoever is logged in. */
export function useDeclinedWords() {
    const readerId = useCurrentMember()?.id ?? null;
    const { names } = useCheckingOff();
    const clock = useFamilyDay();
    const nameOf = (memberId: string) => names.get(memberId);
    return { titleOf: (refusal: Refusal) => declinedTitle(refusal, readerId, nameOf), reasonOf: (refusal: Refusal) => declinedReason(refusal, nameOf, clock), today: clock.today };
}

export function DeclinedNote({ refusals, title, children, className }: { refusals: readonly Refusal[]; title?: ReactNode; children?: ReactNode; className?: string }) {
    const { titleOf, reasonOf } = useDeclinedWords();
    const latest = refusals[0]!;
    return (
        <div className={cn('flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950', className)}>
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden />
            {/* On a phone what can be done about it goes under the words, which need the width. */}
            <div className="flex min-w-0 flex-1 flex-col items-start gap-2 sm:flex-row sm:justify-between sm:gap-3">
                <p className="min-w-0">
                    <span className="font-medium">
                        {title}
                        {titleOf(latest)}.
                    </span>{' '}
                    {reasonOf(latest)}
                </p>
                {children}
            </div>
            <Button
                variant="ghost"
                size="sm"
                className="-my-1 h-8 shrink-0 px-2 text-amber-900 hover:bg-amber-100"
                onClick={() => void Promise.all(refusals.map((refusal) => dismissRefusal(refusal.id))).catch(() => undefined)}
            >
                <X className="h-4 w-4" aria-hidden />
                <span className="sr-only">Dismiss</span>
            </Button>
        </div>
    );
}

/** On a chore's row: what became of a checkoff of it on this day that the server declined, until it is dismissed. */
export function DeclinedCheckoff({ choreId, day, title, className }: { choreId: string; day: Day; /** Which chore, where the row is about several. */ title?: string; className?: string }) {
    const { refusals, place } = useDeclinedChanges();
    const theirs = refusals.filter(({ checkoff }) => checkoff?.choreId === choreId && checkoff.day === day);
    const row = useRef<HTMLDivElement>(null);
    const ids = theirs.map((refusal) => refusal.id).join(' ');
    useEffect(() => {
        const leave = ids ? ids.split(' ').map((id) => place(id, row.current!)) : [];
        return () => leave.forEach((undo) => undo());
    }, [ids, place]);
    if (theirs.length === 0) return null;
    return (
        <div ref={row} role="alert" data-testid={`declined-${choreId}`} className={cn('space-y-2', className)}>
            {declinedByPerson(theirs).map((refusals) => (
                <DeclinedNote key={refusals[0]!.id} refusals={refusals} title={title ? `${title}: ` : undefined} className="rounded-lg px-3 py-2" />
            ))}
        </div>
    );
}
