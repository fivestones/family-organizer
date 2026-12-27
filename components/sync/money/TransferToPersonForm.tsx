'use client';

import React, { useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { mainFirst, useEnvelopes, type Envelope, type UnitDefinition } from '@/lib/data';
import { currencyAsked, NOTHING_ASKED, whyNotMove } from '@/lib/money-asked';
import { formatBalances } from '@/lib/money-format';
import { MoneySourceFields } from './MoneySourceFields';
import { WhyNot } from './WhyNot';

interface TransferToPersonFormProps {
    isOpen: boolean;
    onClose: () => void;
    /** Does it, says how it went, and closes the form if it was done. */
    onSubmit: (sourceEnvelopeId: string, destination: Envelope, amount: number, currency: string, description?: string) => Promise<void>;
    /** Whose money it is. */
    sourceMemberId: string;
    allFamilyMembers: ReadonlyArray<{ id: string; name: string }>;
    sourceMemberEnvelopes: readonly Envelope[];
    unitDefinitions: readonly UnitDefinition[];
    mainCurrency: string;
    /** Envelopes whose new balance is still on its way to this device. */
    awaited: ReadonlySet<string>;
}

/** Sends money from one of a person's envelopes to someone else in the family. */
export default function TransferToPersonForm({ isOpen, onClose, ...rest }: TransferToPersonFormProps) {
    return (
        <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>Transfer Funds to Family Member</DialogTitle>
                </DialogHeader>
                <TransferToPersonFields {...rest} />
            </DialogContent>
        </Dialog>
    );
}

// Mounted when the dialog opens, so every opening starts afresh.
function TransferToPersonFields({ onSubmit, sourceMemberId, allFamilyMembers, sourceMemberEnvelopes, unitDefinitions, mainCurrency, awaited }: Omit<TransferToPersonFormProps, 'isOpen' | 'onClose'>) {
    const [chosenRecipient, setChosenRecipient] = useState<string | null>(null);
    const [envelopeId, setEnvelopeId] = useState<string | null>(null);
    const [asked, setAsked] = useState(NOTHING_ASKED);
    const [description, setDescription] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);

    const recipients = allFamilyMembers.filter((member) => member.id !== sourceMemberId);
    const recipient = recipients.length === 1 ? recipients[0] : recipients.find((member) => member.id === chosenRecipient);
    const from = sourceMemberEnvelopes.length === 1 ? sourceMemberEnvelopes[0] : sourceMemberEnvelopes.find((envelope) => envelope.id === envelopeId);
    const currency = currencyAsked(asked, from, mainCurrency);

    // Money sent to a person goes into the envelope they have chosen as their default.
    const theirs = useEnvelopes(recipient?.id, { enabled: Boolean(recipient) });
    const isLoadingRecipient = Boolean(recipient && theirs.isLoading);
    const destination = recipient && !theirs.isLoading ? (theirs.data.find((envelope) => envelope.isDefault) ?? null) : null;
    const isNewToThem = Boolean(destination && currency && !Object.prototype.hasOwnProperty.call(destination.balances, currency));

    const reasonOfRecipient = !recipient
        ? 'Choose who it is for'
        : theirs.error
          ? `Could not load ${recipient.name}'s envelopes`
          : isLoadingRecipient
            ? 'Loading recipient details...'
            : destination
              ? null
              : `${recipient.name} has no default envelope for it to go into`;
    const reason = reasonOfRecipient ?? whyNotMove({ from, currency, amount: asked.amount, isAwaited: Boolean(from && awaited.has(from.id)), units: unitDefinitions });

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (reason || !from || !currency || !destination || isSubmitting) return;
        setIsSubmitting(true);
        try {
            await onSubmit(from.id, destination, Number(asked.amount), currency, description.trim());
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <form onSubmit={submit}>
            <div className="space-y-4 py-4">
                <div className="grid w-full items-center gap-1.5">
                    <Label htmlFor="dest-member">To Family Member</Label>
                    <Select value={recipient?.id ?? ''} onValueChange={setChosenRecipient} disabled={isSubmitting}>
                        <SelectTrigger id="dest-member">
                            <SelectValue placeholder="Select recipient..." />
                        </SelectTrigger>
                        <SelectContent>
                            {recipients.map((member) => (
                                <SelectItem key={member.id} value={member.id}>
                                    {member.name}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>

                <div className="grid w-full items-center gap-1.5">
                    <Label htmlFor="source-envelope">From Your Envelope</Label>
                    <Select
                        value={from?.id ?? ''}
                        onValueChange={(next) => {
                            setEnvelopeId(next);
                            setAsked(NOTHING_ASKED);
                        }}
                        disabled={isSubmitting}
                    >
                        <SelectTrigger id="source-envelope">
                            <SelectValue placeholder="Select source envelope..." />
                        </SelectTrigger>
                        <SelectContent>
                            {sourceMemberEnvelopes.map((envelope) => (
                                <SelectItem key={envelope.id} value={envelope.id}>
                                    {envelope.name} ({formatBalances(mainFirst(envelope.balances, mainCurrency), [...unitDefinitions])})
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>

                {isNewToThem && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                        {recipient!.name}’s default envelope “{destination!.name}” does not have a {currency} balance yet. This transfer will create that {currency} bucket there; it will not convert the amount.
                    </div>
                )}
                {currency && destination && !isNewToThem && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">Transfers keep the selected currency or unit; no exchange-rate conversion is performed.</div>
                )}

                <MoneySourceFields idPrefix="transfer" from={from} main={mainCurrency} units={unitDefinitions} asked={asked} onChange={setAsked} disabled={isSubmitting} />

                <div className="grid w-full items-center gap-1.5">
                    <Label htmlFor="transfer-description">Description (Optional)</Label>
                    <Input id="transfer-description" type="text" value={description} onChange={(event) => setDescription(event.target.value)} disabled={isSubmitting} placeholder="e.g., For movie ticket" />
                </div>
            </div>
            <DialogFooter>
                <DialogClose asChild>
                    <Button type="button" variant="outline" disabled={isSubmitting}>
                        Cancel
                    </Button>
                </DialogClose>
                <Button type="submit" disabled={isSubmitting || reason !== null} aria-describedby="transfer-person-why-not">
                    {isSubmitting ? (
                        <>
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Transferring...
                        </>
                    ) : (
                        'Confirm Transfer'
                    )}
                </Button>
            </DialogFooter>
            <WhyNot id="transfer-person-why-not" reason={isSubmitting ? null : reason} className="mt-2" />
        </form>
    );
}
