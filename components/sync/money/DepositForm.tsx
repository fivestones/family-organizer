'use client';

import React, { useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { unitPrecision, type Envelope, type UnitDefinition } from '@/lib/data';
import CurrencySelector from './CurrencySelector';
import { WhyNot } from './WhyNot';

interface DepositFormProps {
    envelopes: readonly Envelope[];
    unitDefinitions: readonly UnitDefinition[];
    mainCurrency: string;
    currencyChoices: readonly string[];
    /** Does it and says how it went. Answers whether it was done. */
    onSubmit: (envelope: Envelope, amount: number, currency: string, description: string) => Promise<boolean>;
}

/** Puts money into one of a person's envelopes: their default one, unless a parent says another. */
export default function DepositForm({ envelopes, unitDefinitions, mainCurrency, currencyChoices, onSubmit }: DepositFormProps) {
    const [amount, setAmount] = useState('');
    const [chosenCurrency, setChosenCurrency] = useState<string | null>(null);
    const [chosenEnvelope, setChosenEnvelope] = useState<string | null>(null);
    const [description, setDescription] = useState('');
    const [isDepositing, setIsDepositing] = useState(false);

    const currency = chosenCurrency ?? mainCurrency;
    const into = envelopes.find((envelope) => envelope.id === chosenEnvelope) ?? envelopes.find((envelope) => envelope.isDefault) ?? envelopes[0];
    const step = 1 / 10 ** unitPrecision(currency, unitDefinitions);

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (!into || isDepositing) return;
        setIsDepositing(true);
        try {
            if (!(await onSubmit(into, Number(amount), currency, description.trim()))) return;
            // The next deposit starts from the default envelope again, so money is not put away twice by accident.
            setAmount('');
            setDescription('');
            setChosenEnvelope(null);
        } finally {
            setIsDepositing(false);
        }
    };

    return (
        <section className="rounded-md border p-4">
            <h3 className="mb-3 text-lg font-semibold">Add to Allowance (Manual Deposit)</h3>
            <form onSubmit={submit} className="space-y-3">
                <div>
                    <Label htmlFor="deposit-amount">Amount</Label>
                    <Input
                        id="deposit-amount"
                        type="number"
                        inputMode="decimal"
                        value={amount}
                        onChange={(event) => setAmount(event.target.value)}
                        placeholder={step === 1 ? 'e.g., 10' : 'e.g., 10.00'}
                        step={step}
                        min={step}
                        required
                        disabled={isDepositing}
                    />
                </div>
                <div>
                    <Label htmlFor="deposit-currency">Currency/Unit</Label>
                    <CurrencySelector id="deposit-currency" value={currency} onChange={setChosenCurrency} choices={currencyChoices} units={unitDefinitions} disabled={isDepositing} />
                </div>
                <div>
                    <Label htmlFor="deposit-envelope">Into</Label>
                    <Select value={into?.id ?? ''} onValueChange={setChosenEnvelope} disabled={isDepositing || envelopes.length === 0}>
                        <SelectTrigger id="deposit-envelope">
                            <SelectValue placeholder="No envelopes yet" />
                        </SelectTrigger>
                        <SelectContent>
                            {envelopes.map((envelope) => (
                                <SelectItem key={envelope.id} value={envelope.id}>
                                    {envelope.name}
                                    {envelope.isDefault ? ' (default)' : ''}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                <div>
                    <Label htmlFor="deposit-description">Description (Optional)</Label>
                    <Input id="deposit-description" type="text" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="e.g., Weekly allowance" disabled={isDepositing} />
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Button type="submit" disabled={isDepositing || !into} aria-describedby="deposit-why-not">
                        {isDepositing ? (
                            <>
                                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Depositing...
                            </>
                        ) : (
                            'Deposit Funds'
                        )}
                    </Button>
                    <WhyNot id="deposit-why-not" reason={into ? null : 'There is no envelope yet'} className="justify-start sm:justify-start" />
                </div>
            </form>
        </section>
    );
}
