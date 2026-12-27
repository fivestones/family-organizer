'use client';

import { Fragment, useId, useRef, useState } from 'react';
import { CalendarClock, ChevronDown, ChevronRight, CircleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { confirmNepaliCorrections, correctionNotice, correctionsToShow, leaveNepaliCorrections, leavingIt, useCorrectionsInWords, type CorrectionInWords } from '@/lib/data';
import { cn } from '@/lib/utils';
import { useCurrentMember, useIsParent, useSession } from './session';

// Word of a corrected Nepali calendar. Every parent has it above whichever page is open until one of them confirms, or
// until they leave that to another.

/** Whether these can be left to another parent, or have been. */
function useLeavingIt(corrections: readonly CorrectionInWords[]) {
    return leavingIt(corrections, useCurrentMember()?.id ?? '', useSession().family);
}

function useConfirmedBy(correction: CorrectionInWords) {
    const { family } = useSession();
    const { leftTo } = useLeavingIt([correction]);
    const { isConfirmed, confirmedBy } = correction;
    if (!isConfirmed) return leftTo ? `Left to ${leftTo}` : 'Not confirmed yet';
    return confirmedBy ? `Confirmed by ${family.find(({ id }) => id === confirmedBy)?.name ?? 'someone'}` : 'Confirmed';
}

/** What nobody has confirmed yet, above the page. */
export function NepaliDatesNotice() {
    const unconfirmed = correctionsToShow(useCorrectionsInWords({ enabled: useIsParent() }), useCurrentMember()?.id ?? '', useSession().family);
    const [isOpen, setIsOpen] = useState(false);
    // Once confirmed there are none, while the dialog that showed them is still on its way out.
    const shown = useRef<CorrectionInWords[]>([]);
    if (unconfirmed.length > 0) shown.current = unconfirmed;
    return (
        <>
            {unconfirmed.length > 0 ? (
                <section
                    aria-label="Nepali dates corrected"
                    data-testid="nepali-dates-notice"
                    className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950"
                >
                    <CalendarClock className="h-5 w-5 shrink-0 text-amber-700" aria-hidden />
                    <p className="min-w-48 flex-1">{correctionNotice(unconfirmed)}</p>
                    <Button variant="outline" size="sm" className="h-8 shrink-0 border-amber-300 bg-transparent px-3 text-amber-950 hover:bg-amber-100" onClick={() => setIsOpen(true)}>
                        See changes
                    </Button>
                </section>
            ) : null}
            <Changes corrections={shown.current} open={isOpen && unconfirmed.length > 0} onClose={() => setIsOpen(false)} />
        </>
    );
}

/** A line in the calendar's settings, for a parent to look back at what was corrected last. */
export function LastCorrection({ className }: { className?: string }) {
    const [last] = useCorrectionsInWords({ enabled: useIsParent() });
    return last ? <LookBack last={last} className={className} /> : null;
}

function LookBack({ last, className }: { last: CorrectionInWords; className?: string }) {
    const confirmedBy = useConfirmedBy(last);
    const [isOpen, setIsOpen] = useState(false);
    return (
        <>
            <button type="button" className={cn('flex w-full items-center gap-3 text-left transition-colors hover:bg-slate-50', className)} onClick={() => setIsOpen(true)}>
                <span className="min-w-0 flex-1 space-y-0.5">
                    <span className="block text-sm font-medium">Corrected dates for {last.years}</span>
                    <span className="block text-xs text-muted-foreground">
                        {last.foundOn} · {confirmedBy}
                    </span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            </button>
            <Changes corrections={[last]} open={isOpen} onClose={() => setIsOpen(false)} />
        </>
    );
}

/** What changed, with the buttons that say it has been seen: for every parent, or for this one alone. */
function Changes({ corrections, open, onClose }: { corrections: readonly CorrectionInWords[]; open: boolean; onClose: () => void }) {
    const [isSaving, setIsSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const unconfirmed = corrections.filter((correction) => !correction.isConfirmed);
    const { to, leftToYou } = useLeavingIt(unconfirmed);

    async function answer(save: typeof confirmNepaliCorrections) {
        setIsSaving(true);
        setError(null);
        try {
            await save(unconfirmed.map(({ id }) => id));
            onClose();
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : 'It could not be saved. Please try again.');
        } finally {
            setIsSaving(false);
        }
    }

    return (
        <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
            <DialogContent className="flex max-h-[90dvh] flex-col gap-0 p-0 sm:max-w-xl" data-testid="nepali-dates">
                <DialogHeader className="px-6 pb-4 pt-6">
                    <DialogTitle>Nepali dates corrected</DialogTitle>
                    <DialogDescription>What moved, and what the days are called now.</DialogDescription>
                </DialogHeader>
                <div className="min-h-0 flex-1 space-y-8 overflow-y-auto border-t px-6 py-5">
                    {corrections.map((correction) => (
                        <Correction key={correction.id} correction={correction} />
                    ))}
                </div>
                {unconfirmed.length > 0 ? (
                    <div className="space-y-3 border-t px-6 py-4">
                        <div className="space-y-1 text-xs text-muted-foreground">
                            {leftToYou ? <p className="font-medium text-foreground">{leftToYou}</p> : null}
                            <p>Confirming takes this notice away for every parent.{to ? ` Leaving it to ${to} takes it away for you alone.` : null}</p>
                            {error ? (
                                <p role="alert" className="text-destructive">
                                    {error}
                                </p>
                            ) : null}
                        </div>
                        <DialogFooter className="gap-2 sm:space-x-0">
                            {to ? (
                                <Button variant="outline" disabled={isSaving} onClick={() => void answer(leaveNepaliCorrections)}>
                                    Leave it to {to}
                                </Button>
                            ) : null}
                            <Button disabled={isSaving} onClick={() => void answer(confirmNepaliCorrections)}>
                                {isSaving ? 'Saving…' : 'Confirm'}
                            </Button>
                        </DialogFooter>
                    </div>
                ) : null}
            </DialogContent>
        </Dialog>
    );
}

function Correction({ correction }: { correction: CorrectionInWords }) {
    const { years, because, canChange, isConfirmed, foundOn, months, moved, stayed } = correction;
    const confirmedBy = useConfirmedBy(correction);
    const [showsStayed, setShowsStayed] = useState(false);
    const stayedId = useId();
    return (
        <article className="space-y-5 text-sm">
            <div className="space-y-1">
                <h3 className="font-semibold">Dates for {years}</h3>
                <p className="text-muted-foreground">
                    {because}
                    {canChange ? ` ${canChange}` : null}
                </p>
                {isConfirmed ? (
                    <p className="text-muted-foreground">
                        {foundOn} · {confirmedBy}
                    </p>
                ) : null}
            </div>

            <section className="space-y-2">
                <h4 className="font-semibold">{moved.length > 0 ? 'Events that moved' : 'No events moved'}</h4>
                {moved.length > 0 ? (
                    <ul className="divide-y rounded-lg border">
                        {moved.map(({ itemId, title, dates }) => (
                            <li key={itemId} className="space-y-1.5 px-3 py-2.5">
                                <p className="font-medium">{title}</p>
                                {dates.map(({ key, nepali, was, now, otherMonth }) => (
                                    <Fragment key={key}>
                                        <Changed name={nepali} was={was} now={now} />
                                        {otherMonth ? (
                                            <div data-testid="nepali-other-month" className="flex gap-2 rounded-md bg-amber-50 px-2.5 py-2 text-amber-950">
                                                <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden />
                                                <div>
                                                    <p className="font-medium">Now in another month: {otherMonth.now}</p>
                                                    <p className="text-xs leading-5">{otherMonth.why}</p>
                                                </div>
                                            </div>
                                        ) : null}
                                    </Fragment>
                                ))}
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p className="text-muted-foreground">Only events that keep to a Nepali date move.</p>
                )}
            </section>

            {stayed.length > 0 ? (
                <section className="space-y-2">
                    <button type="button" className="flex w-full items-center justify-between gap-3 text-left font-semibold" aria-expanded={showsStayed} aria-controls={stayedId} onClick={() => setShowsStayed(!showsStayed)}>
                        {stayed.length === 1 ? '1 event stays where it is' : `${stayed.length} events stay where they are`}
                        <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', showsStayed && 'rotate-180')} aria-hidden />
                    </button>
                    <p className="text-muted-foreground">They keep to their Gregorian date, which has another Nepali one now.</p>
                    <ul id={stayedId} hidden={!showsStayed} className="divide-y rounded-lg border">
                        {stayed.map(({ key, title, on, was, now }) => (
                            <li key={key} className="space-y-1.5 px-3 py-2.5">
                                <p className="font-medium">{title}</p>
                                <Changed name={on} was={was} now={now} />
                            </li>
                        ))}
                    </ul>
                </section>
            ) : null}

            {months.length > 0 ? (
                <section className="space-y-2">
                    <h4 className="font-semibold">Months that begin on another day</h4>
                    <ul className="divide-y rounded-lg border">
                        {months.map(({ key, name, was, now }) => (
                            <li key={key} className="px-3 py-2.5">
                                <Changed name={name} was={was} now={now} />
                            </li>
                        ))}
                    </ul>
                </section>
            ) : null}
        </article>
    );
}

function Changed({ name, was, now }: { name: string; was: string; now: string }) {
    return (
        <div className="flex items-baseline justify-between gap-4">
            <span className="text-muted-foreground">{name}</span>
            <span className="text-right">
                <span className="font-medium">{now}</span> <span className="text-xs text-muted-foreground">{now === was ? 'the same day' : `was ${was}`}</span>
            </span>
        </div>
    );
}
