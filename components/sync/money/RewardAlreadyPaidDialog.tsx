'use client';

import React, { useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { WhyNot } from './WhyNot';
import { formatBalances, type UnitDefinition } from '@/lib/money-format';
import { useEnvelopes, useLedger } from '@/lib/data';

export interface UnpaidReward {
    completionId: string;
    choreTitle: string;
    dateDue: string;
    amount: number;
    unit: string;
}

interface RewardAlreadyPaidDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    memberId: string;
    memberName: string;
    rewards: readonly UnpaidReward[];
    unitDefinitions: UnitDefinition[];
    /** Records that the deposit paid the reward. Rejects with what went wrong. */
    onLink: (completionId: string, transactionId: string) => Promise<void>;
}

function shortDay(day: string): string {
    return new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/**
 * For a fixed reward a parent already paid by hand: they pick the reward, then the deposit that paid it, from the
 * member's own deposits in the reward's currency. Nothing is matched for them, by amount or by what a deposit says.
 */
export default function RewardAlreadyPaidDialog({ open, onOpenChange, memberId, memberName, rewards, unitDefinitions, onLink }: RewardAlreadyPaidDialogProps) {
    const [completionId, setCompletionId] = useState<string | null>(null);
    const [transactionId, setTransactionId] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const { data: envelopes } = useEnvelopes(memberId, { enabled: open });
    const envelopeIds = useMemo(() => envelopes.map((envelope) => envelope.id), [envelopes]);
    const { data: ledger } = useLedger({ envelopeIds, limit: 200 }, { enabled: open && envelopeIds.length > 0 });

    const reward = rewards.find((candidate) => candidate.completionId === completionId) ?? (rewards.length === 1 ? rewards[0] : undefined);
    const deposits = useMemo(
        () => (reward ? ledger.filter((entry) => entry.type === 'deposit' && entry.amount > 0 && entry.currency.toUpperCase() === reward.unit.toUpperCase()).slice(0, 20) : []),
        [ledger, reward]
    );

    const close = (next: boolean) => {
        if (!next) {
            setCompletionId(null);
            setTransactionId(null);
            setError(null);
        }
        onOpenChange(next);
    };

    const save = async () => {
        if (!reward || !transactionId) return;
        setIsSaving(true);
        setError(null);
        try {
            await onLink(reward.completionId, transactionId);
            close(false);
        } catch (thrown) {
            setError(thrown instanceof Error ? thrown.message : 'That could not be recorded.');
        } finally {
            setIsSaving(false);
        }
    };

    const option = 'flex w-full items-baseline justify-between gap-3 rounded-md border px-3 py-2 text-left text-sm transition-colors hover:bg-muted';
    const chosen = 'border-primary bg-primary/5';

    return (
        <Dialog open={open} onOpenChange={close}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>Reward already paid</DialogTitle>
                    <DialogDescription>Choose the deposit that already paid {memberName} for it. That reward is then left out of every payment.</DialogDescription>
                </DialogHeader>

                {rewards.length > 1 && (
                    <div className="space-y-2">
                        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Reward</p>
                        {rewards.map((candidate) => (
                            <button
                                key={candidate.completionId}
                                type="button"
                                className={`${option} ${candidate.completionId === reward?.completionId ? chosen : ''}`}
                                onClick={() => {
                                    setCompletionId(candidate.completionId);
                                    setTransactionId(null);
                                }}
                            >
                                <span>
                                    {candidate.choreTitle}, {shortDay(candidate.dateDue)}
                                </span>
                                <span className="font-mono tabular-nums">{formatBalances({ [candidate.unit]: candidate.amount }, unitDefinitions)}</span>
                            </button>
                        ))}
                    </div>
                )}

                {reward && (
                    <div className="space-y-2">
                        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                            Deposit that paid {reward.choreTitle}, {shortDay(reward.dateDue)}
                        </p>
                        {deposits.length === 0 ? (
                            <p className="text-sm text-muted-foreground">No deposits in {reward.unit.toUpperCase()} to {memberName}&apos;s envelopes.</p>
                        ) : (
                            <div className="max-h-64 space-y-2 overflow-y-auto">
                                {deposits.map((entry) => (
                                    <button key={entry.id} type="button" className={`${option} ${entry.id === transactionId ? chosen : ''}`} onClick={() => setTransactionId(entry.id)}>
                                        <span>
                                            <span className="block">{entry.description || 'Deposit'}</span>
                                            <span className="block text-xs text-muted-foreground">{new Date(entry.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</span>
                                        </span>
                                        <span className="font-mono tabular-nums">{formatBalances({ [entry.currency]: entry.amount }, unitDefinitions)}</span>
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                )}

                {error && <p className="text-sm text-destructive">{error}</p>}

                <DialogFooter>
                    <Button variant="outline" onClick={() => close(false)} disabled={isSaving}>
                        Cancel
                    </Button>
                    <Button onClick={save} disabled={!reward || !transactionId || isSaving} aria-describedby="why-not-record-paid">
                        {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        Record as paid
                    </Button>
                </DialogFooter>
                <WhyNot id="why-not-record-paid" reason={isSaving ? null : !reward ? 'Choose the reward that was paid' : transactionId ? null : deposits.length > 0 ? 'Choose the deposit that paid it' : 'There is no deposit to match it to'} />
            </DialogContent>
        </Dialog>
    );
}
