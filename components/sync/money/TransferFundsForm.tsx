'use client';

import React, { useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { mainFirst, type Envelope, type UnitDefinition } from '@/lib/data';
import { currencyAsked, NOTHING_ASKED, whyNotMove } from '@/lib/money-asked';
import { formatBalances } from '@/lib/money-format';
import { MoneySourceFields } from './MoneySourceFields';
import { WhyNot } from './WhyNot';

interface TransferFundsFormProps {
    /** The envelope the money comes out of. The form is open while there is one. */
    source: Envelope | null;
    onClose: () => void;
    /** Does it, says how it went, and closes the form if it was done. */
    onSubmit: (amount: number, currency: string, destinationEnvelopeId: string) => Promise<void>;
    /** Every envelope of the same person. */
    allEnvelopes: readonly Envelope[];
    unitDefinitions: readonly UnitDefinition[];
    mainCurrency: string;
    /** Envelopes whose new balance is still on its way to this device. */
    awaited: ReadonlySet<string>;
}

/** Moves money from one of a person's envelopes to another. */
export default function TransferFundsForm({ source, onClose, ...rest }: TransferFundsFormProps) {
    if (!source) return null;
    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="sm:max-w-[480px]">
                <DialogHeader>
                    <DialogTitle>Transfer Funds from {source.name}</DialogTitle>
                </DialogHeader>
                <TransferFields key={source.id} source={source} {...rest} />
            </DialogContent>
        </Dialog>
    );
}

function TransferFields({ source, onSubmit, allEnvelopes, unitDefinitions, mainCurrency, awaited }: Omit<TransferFundsFormProps, 'source' | 'onClose'> & { source: Envelope }) {
    const [asked, setAsked] = useState(NOTHING_ASKED);
    const [chosenDestination, setChosenDestination] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);

    const destinations = allEnvelopes.filter((envelope) => envelope.id !== source.id);
    // With one other envelope there is nowhere else for it to go.
    const destination = destinations.length === 1 ? destinations[0] : destinations.find((envelope) => envelope.id === chosenDestination);
    const currency = currencyAsked(asked, source, mainCurrency);
    const reason =
        destinations.length === 0
            ? 'There is no other envelope to move it to'
            : (whyNotMove({ from: source, currency, amount: asked.amount, isAwaited: awaited.has(source.id), units: unitDefinitions }) ?? (destination ? null : 'Choose where it goes'));

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (reason || !currency || !destination || isSubmitting) return;
        setIsSubmitting(true);
        try {
            await onSubmit(Number(asked.amount), currency, destination.id);
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <form onSubmit={submit}>
            <div className="space-y-4 py-4">
                <MoneySourceFields idPrefix="transfer" from={source} main={mainCurrency} units={unitDefinitions} asked={asked} onChange={setAsked} disabled={isSubmitting} />

                <div className="grid w-full items-center gap-1.5">
                    <Label htmlFor="destination-envelope">To</Label>
                    <Select value={destination?.id ?? ''} onValueChange={setChosenDestination} disabled={isSubmitting || destinations.length === 0}>
                        <SelectTrigger id="destination-envelope">
                            <SelectValue placeholder={destinations.length === 0 ? 'No other envelopes' : 'Select destination'} />
                        </SelectTrigger>
                        <SelectContent>
                            {destinations.map((envelope) => (
                                <SelectItem key={envelope.id} value={envelope.id}>
                                    {envelope.name} ({formatBalances(mainFirst(envelope.balances, mainCurrency), [...unitDefinitions])})
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            </div>
            <DialogFooter>
                <DialogClose asChild>
                    <Button type="button" variant="outline" disabled={isSubmitting}>
                        Cancel
                    </Button>
                </DialogClose>
                <Button type="submit" disabled={isSubmitting || reason !== null} aria-describedby="transfer-why-not">
                    {isSubmitting ? (
                        <>
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Transferring...
                        </>
                    ) : (
                        'Confirm Transfer'
                    )}
                </Button>
            </DialogFooter>
            <WhyNot id="transfer-why-not" reason={isSubmitting ? null : reason} className="mt-2" />
        </form>
    );
}
