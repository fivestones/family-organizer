'use client';

import React, { useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { mainFirst, sourceEnvelope, type Envelope, type UnitDefinition } from '@/lib/data';
import { currencyAsked, NOTHING_ASKED, whyNotMove } from '@/lib/money-asked';
import { formatBalances } from '@/lib/money-format';
import { NEEDS_A_PARENT } from '@/lib/withdrawals';
import { MoneySourceFields } from './MoneySourceFields';
import { WhyNot } from './WhyNot';

interface WithdrawFormProps {
    isOpen: boolean;
    onClose: () => void;
    /** Does it, says how it went, and closes the form if it was done. */
    onSubmit: (envelopeId: string, amount: number, currency: string, description?: string) => Promise<void>;
    memberEnvelopes: readonly Envelope[];
    unitDefinitions: readonly UnitDefinition[];
    mainCurrency: string;
    /** Envelopes whose new balance is still on its way to this device. */
    awaited: ReadonlySet<string>;
    /** Whoever is asking is not a parent, and one has to agree. */
    needsParent: boolean;
}

/** Takes money out of an envelope. */
export default function WithdrawForm({ isOpen, onClose, ...rest }: WithdrawFormProps) {
    return (
        <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="sm:max-w-[480px]">
                <DialogHeader>
                    <DialogTitle>Withdraw Funds</DialogTitle>
                </DialogHeader>
                <WithdrawFields {...rest} />
            </DialogContent>
        </Dialog>
    );
}

// Mounted when the dialog opens, so every opening starts afresh.
function WithdrawFields({ onSubmit, memberEnvelopes, unitDefinitions, mainCurrency, awaited, needsParent }: Omit<WithdrawFormProps, 'isOpen' | 'onClose'>) {
    const [envelopeId, setEnvelopeId] = useState<string | null>(null);
    const [asked, setAsked] = useState(NOTHING_ASKED);
    const [description, setDescription] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);

    const from = sourceEnvelope(memberEnvelopes, envelopeId);
    const currency = currencyAsked(asked, from, mainCurrency);
    const reason = whyNotMove({ from, currency, amount: asked.amount, isAwaited: Boolean(from && awaited.has(from.id)), units: unitDefinitions });

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (reason || !from || !currency || isSubmitting) return;
        setIsSubmitting(true);
        try {
            await onSubmit(from.id, Number(asked.amount), currency, description.trim());
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <form onSubmit={submit}>
            <div className="space-y-4 py-4">
                <div className="grid w-full items-center gap-1.5">
                    <Label htmlFor="withdraw-envelope">From Envelope</Label>
                    <Select
                        value={from?.id ?? ''}
                        onValueChange={(next) => {
                            setEnvelopeId(next);
                            setAsked(NOTHING_ASKED);
                        }}
                        disabled={isSubmitting}
                    >
                        <SelectTrigger id="withdraw-envelope">
                            <SelectValue placeholder="Select envelope..." />
                        </SelectTrigger>
                        <SelectContent>
                            {memberEnvelopes.map((envelope) => (
                                <SelectItem key={envelope.id} value={envelope.id}>
                                    {envelope.name} ({formatBalances(mainFirst(envelope.balances, mainCurrency), [...unitDefinitions])})
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>

                <MoneySourceFields idPrefix="withdraw" from={from} main={mainCurrency} units={unitDefinitions} asked={asked} onChange={setAsked} disabled={isSubmitting} />

                <div className="grid w-full items-center gap-1.5">
                    <Label htmlFor="withdraw-description">Description (Optional)</Label>
                    <Input id="withdraw-description" type="text" value={description} onChange={(event) => setDescription(event.target.value)} placeholder={needsParent ? 'What it is for' : 'e.g., Cash withdrawal'} disabled={isSubmitting} />
                </div>
                {needsParent ? <p className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">{NEEDS_A_PARENT}</p> : null}
            </div>
            <DialogFooter>
                <DialogClose asChild>
                    <Button type="button" variant="outline" disabled={isSubmitting}>
                        Cancel
                    </Button>
                </DialogClose>
                <Button type="submit" disabled={isSubmitting || reason !== null} aria-describedby="withdraw-why-not">
                    {isSubmitting ? (
                        <>
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Withdrawing...
                        </>
                    ) : needsParent ? (
                        'Ask to Withdraw'
                    ) : (
                        'Confirm Withdraw'
                    )}
                </Button>
            </DialogFooter>
            <WhyNot id="withdraw-why-not" reason={isSubmitting ? null : reason} className="mt-2" />
        </form>
    );
}
