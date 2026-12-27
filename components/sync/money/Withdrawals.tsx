'use client';

import { useRef, useState } from 'react';
import { HandCoins, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { momentName, requestFinance, useFamilyMembers, useUnitDefinitions, useWithdrawals, type Withdrawal, type WithdrawalOutcome } from '@/lib/data';
import { amountOf, reasonGiven, waitingFor, withdrawalNotice } from '@/lib/withdrawals';
import { useCurrentMember, useIsParent } from '@/components/sync/session';

// Withdrawals that kids have made and no parent has said anything to. Every parent has word of them above whichever page
// is open, and they are on the kid's own money page, where the kid can take one back.

const useNameOf = () => {
    const { data: family } = useFamilyMembers();
    return (memberId: string) => family.find(({ id }) => id === memberId)?.name ?? 'Someone';
};

/** Above the page, for a parent. */
export function WithdrawalsNotice() {
    const { data: withdrawals } = useWithdrawals({ enabled: useIsParent() });
    const { data: units } = useUnitDefinitions();
    const { data: family } = useFamilyMembers();
    const nameOf = useNameOf();
    // Said once it can say who.
    const waiting = family.length > 0 ? waitingFor(withdrawals) : [];
    const [isOpen, setIsOpen] = useState(false);
    // Once the last is answered there are none, while the dialog that showed it is still on its way out.
    const shown = useRef<Withdrawal[]>([]);
    if (waiting.length > 0) shown.current = waiting;
    return (
        <>
            {waiting.length > 0 ? (
                <section
                    aria-label="Withdrawals waiting for a parent"
                    data-testid="withdrawals-notice"
                    className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-950"
                >
                    <HandCoins className="h-5 w-5 shrink-0 text-emerald-700" aria-hidden />
                    <p className="min-w-48 flex-1">{withdrawalNotice(waiting, nameOf, units)}</p>
                    <Button variant="outline" size="sm" className="h-8 shrink-0 border-emerald-300 bg-transparent px-3 text-emerald-950 hover:bg-emerald-100" onClick={() => setIsOpen(true)}>
                        Review
                    </Button>
                </section>
            ) : null}
            <Dialog open={isOpen && waiting.length > 0} onOpenChange={setIsOpen}>
                <DialogContent className="sm:max-w-[520px]">
                    <DialogHeader>
                        <DialogTitle>{shown.current.length === 1 ? 'A withdrawal' : 'Withdrawals'} to agree to</DialogTitle>
                        <DialogDescription>The money is set aside until you or another parent answers. If you decline, it goes back into the envelope.</DialogDescription>
                    </DialogHeader>
                    <WithdrawalList withdrawals={waiting.length > 0 ? waiting : shown.current} namesThem />
                </DialogContent>
            </Dialog>
        </>
    );
}

/** Each with the buttons for whoever is looking. `namesThem` says whose each is. */
export function WithdrawalList({ withdrawals, namesThem = false }: { withdrawals: readonly Withdrawal[]; namesThem?: boolean }) {
    return (
        <ul className="divide-y">
            {withdrawals.map((withdrawal) => (
                <Waiting key={withdrawal.id} withdrawal={withdrawal} namesThem={namesThem} />
            ))}
        </ul>
    );
}

function Waiting({ withdrawal, namesThem }: { withdrawal: Withdrawal; namesThem: boolean }) {
    const { data: units } = useUnitDefinitions();
    const isParent = useIsParent();
    const currentUser = useCurrentMember();
    const nameOf = useNameOf();
    const { toast } = useToast();
    const [answering, setAnswering] = useState<WithdrawalOutcome | null>(null);
    // Declining asks for a word of why first.
    const [isDeclining, setIsDeclining] = useState(false);
    const [note, setNote] = useState('');

    const amount = amountOf(withdrawal, units);
    const reason = reasonGiven(withdrawal);

    async function answer(outcome: WithdrawalOutcome) {
        setAnswering(outcome);
        try {
            await requestFinance({ operation: 'withdraw-decide', withdrawalId: withdrawal.id, outcome, ...(outcome === 'declined' && note.trim() ? { note: note.trim() } : {}) });
            // The buttons stay busy until word of it has come, which takes this line away.
        } catch (error) {
            setAnswering(null);
            toast({ title: 'Could Not Save', description: error instanceof Error ? error.message : 'Try again in a moment.', variant: 'destructive' });
        }
    }

    const button = (outcome: WithdrawalOutcome, label: string, variant: 'default' | 'outline', onClick: () => void = () => void answer(outcome)) => (
        <Button type="button" size="sm" variant={variant} disabled={answering !== null} onClick={onClick} aria-label={`${label}: ${amount} for ${nameOf(withdrawal.memberId)}`}>
            {answering === outcome ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}
            {label}
        </Button>
    );

    return (
        <li className="flex flex-wrap items-center gap-x-4 gap-y-3 py-3 first:pt-0 last:pb-0" data-testid={`withdrawal-${withdrawal.id}`}>
            <div className="min-w-44 flex-1">
                <p className="font-semibold tabular-nums">
                    {namesThem ? `${nameOf(withdrawal.memberId)} · ` : ''}
                    {amount}
                </p>
                {reason ? <p className="text-sm">{reason}</p> : null}
                <p className="text-xs text-muted-foreground">
                    From {withdrawal.envelopeName} · {momentName(withdrawal.askedAt, 'short')}
                </p>
            </div>
            {isDeclining ? (
                <form
                    className="flex w-full items-center gap-2"
                    onSubmit={(event) => {
                        event.preventDefault();
                        void answer('declined');
                    }}
                >
                    <Input autoFocus aria-label="Why (optional)" placeholder="Why (optional)" className="h-9" value={note} disabled={answering !== null} onChange={(event) => setNote(event.target.value)} />
                    <Button type="button" size="sm" variant="ghost" disabled={answering !== null} onClick={() => setIsDeclining(false)}>
                        Back
                    </Button>
                    <Button type="submit" size="sm" variant="destructive" disabled={answering !== null}>
                        {answering ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}
                        Decline
                    </Button>
                </form>
            ) : isParent ? (
                <div className="flex shrink-0 gap-2">
                    {button('declined', 'Decline', 'outline', () => setIsDeclining(true))}
                    {button('agreed', 'Agree', 'default')}
                </div>
            ) : currentUser?.id === withdrawal.memberId ? (
                button('canceled', 'Take Back', 'outline')
            ) : null}
        </li>
    );
}
