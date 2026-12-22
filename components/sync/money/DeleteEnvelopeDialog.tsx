'use client';

import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { Envelope } from '@/lib/data';
import { WhyNot } from './WhyNot';

interface DeleteEnvelopeDialogProps {
    /** The dialog is open while there is one. */
    envelope: Envelope | null;
    onClose: () => void;
    /** Does it, says how it went, and closes the dialog if it was done. */
    onConfirm: (transferTargetId: string, newDefaultId: string | null) => Promise<void>;
    /** Every envelope of the same person. */
    allEnvelopes: readonly Envelope[];
}

/** Puts an envelope away, asking only what there is to ask: where its money goes, and which is the default now. */
export default function DeleteEnvelopeDialog({ envelope, onClose, ...rest }: DeleteEnvelopeDialogProps) {
    if (!envelope) return null;
    return (
        <AlertDialog open onOpenChange={(open) => !open && onClose()}>
            <AlertDialogContent>
                <DeleteEnvelopeFields key={envelope.id} envelope={envelope} {...rest} />
            </AlertDialogContent>
        </AlertDialog>
    );
}

function DeleteEnvelopeFields({ envelope, onConfirm, allEnvelopes }: Omit<DeleteEnvelopeDialogProps, 'envelope' | 'onClose'> & { envelope: Envelope }) {
    const others = allEnvelopes.filter((other) => other.id !== envelope.id);
    // With one other envelope, everything is it.
    const only = others.length === 1 ? others[0]!.id : null;
    const [chosenTarget, setChosenTarget] = useState<string | null>(null);
    const [chosenDefault, setChosenDefault] = useState<string | null>(null);
    const [isDeleting, setIsDeleting] = useState(false);

    const hasFunds = Object.values(envelope.balances).some((amount) => amount !== 0);
    const newDefault = envelope.isDefault ? (only ?? chosenDefault) : null;
    // The server is always told of a destination. For an empty envelope it is a formality: the new default, or any.
    const target = hasFunds ? (only ?? chosenTarget) : (newDefault ?? others[0]?.id ?? null);
    const reason = others.length === 0 ? 'The only envelope cannot be deleted' : hasFunds && !target ? 'Choose where its money goes' : envelope.isDefault && !newDefault ? 'Choose a new default' : null;

    const confirm = async (event: React.MouseEvent) => {
        // The dialog stays until the server has answered; whoever opened it closes it.
        event.preventDefault();
        if (reason || !target || isDeleting) return;
        setIsDeleting(true);
        try {
            await onConfirm(target, newDefault);
        } finally {
            setIsDeleting(false);
        }
    };

    const picker = (id: string, label: string, value: string | null, onChange: (id: string) => void, placeholder: string) => (
        <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor={id} className="text-right">
                {label}
                <span className="text-destructive">*</span>
            </Label>
            <Select value={value ?? ''} onValueChange={onChange} disabled={isDeleting}>
                <SelectTrigger id={id} className="col-span-3">
                    <SelectValue placeholder={placeholder} />
                </SelectTrigger>
                <SelectContent>
                    {others.map((other) => (
                        <SelectItem key={other.id} value={other.id}>
                            {other.name}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </div>
    );

    return (
        <>
            <AlertDialogHeader>
                <AlertDialogTitle>Delete Envelope: {envelope.name}?</AlertDialogTitle>
                <AlertDialogDescription>
                    {hasFunds
                        ? 'This action cannot be undone. All funds currently in this envelope must be transferred to another envelope.'
                        : 'This envelope is empty, so there is nothing to move. Deleting it cannot be undone.'}
                    {envelope.isDefault &&
                        (hasFunds ? ' Since this is your default envelope, you must also select a new default.' : ' Since this is your default envelope, choose which one becomes the default.')}
                </AlertDialogDescription>
            </AlertDialogHeader>

            {(hasFunds || envelope.isDefault) && (
                <div className="grid gap-4 py-4">
                    {hasFunds && picker('transfer-target', 'Transfer Funds To', target, setChosenTarget, 'Select envelope...')}
                    {envelope.isDefault && picker('new-default', 'New Default', newDefault, setChosenDefault, 'Select new default...')}
                </div>
            )}

            <AlertDialogFooter>
                <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
                <AlertDialogAction
                    onClick={confirm}
                    disabled={isDeleting || reason !== null}
                    aria-describedby="delete-envelope-why-not"
                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                >
                    {isDeleting ? (
                        <>
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Deleting...
                        </>
                    ) : (
                        'Confirm Delete'
                    )}
                </AlertDialogAction>
            </AlertDialogFooter>
            <WhyNot id="delete-envelope-why-not" reason={isDeleting ? null : reason} />
        </>
    );
}
