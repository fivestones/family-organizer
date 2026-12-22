'use client';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { spendable, startingCurrency, unitPrecision, type Envelope, type UnitDefinition } from '@/lib/data';
import { heldIn } from '@/lib/money';
import { formatBalances } from '@/lib/money-format';

/** What the person has said of the money to move. The currency is `null` until they choose one themselves. */
export interface MoneyAsked {
    currency: string | null;
    amount: string;
}

export const NOTHING_ASKED: MoneyAsked = { currency: null, amount: '' };

/** The currency that will be moved: the one chosen, or else the one the envelope starts on. */
export const currencyAsked = (asked: MoneyAsked, from: Envelope | null | undefined, main: string): string | null => asked.currency ?? (from ? startingCurrency(from.balances, main) : null);

interface MoneySourceFieldsProps {
    idPrefix: string;
    from: Envelope | null | undefined;
    main: string;
    units: readonly UnitDefinition[];
    asked: MoneyAsked;
    onChange: (asked: MoneyAsked) => void;
    disabled: boolean;
}

/** How much to take from an envelope and, only when it holds more than one currency, in which. */
export function MoneySourceFields({ idPrefix, from, main, units, asked, onChange, disabled }: MoneySourceFieldsProps) {
    const currency = currencyAsked(asked, from, main);
    const available = from ? spendable(from.balances, main) : [];
    const isChoice = available.length > 1 || (currency !== null && !available.includes(currency) && available.length > 0);
    const held = from && currency ? heldIn(from, currency, units) : 0;
    const step = 1 / 10 ** (currency ? unitPrecision(currency, units) : 2);

    return (
        <>
            {isChoice && (
                <div className="grid w-full items-center gap-1.5">
                    <Label htmlFor={`${idPrefix}-currency`}>Currency/Unit</Label>
                    <Select value={currency ?? ''} onValueChange={(next) => onChange({ ...asked, currency: next })} disabled={disabled}>
                        <SelectTrigger id={`${idPrefix}-currency`}>
                            <SelectValue placeholder="Select currency..." />
                        </SelectTrigger>
                        <SelectContent>
                            {available.map((code) => (
                                <SelectItem key={code} value={code}>
                                    {code} ({formatBalances({ [code]: from!.balances[code]! }, [...units])})
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            )}
            <div className="grid w-full items-center gap-1.5">
                <div className="flex items-baseline justify-between gap-2">
                    <Label htmlFor={`${idPrefix}-amount`}>Amount</Label>
                    {held > 0 && <span className="text-xs text-muted-foreground">{formatBalances({ [currency!]: held }, [...units])} available</span>}
                </div>
                <Input
                    id={`${idPrefix}-amount`}
                    type="number"
                    inputMode="decimal"
                    value={asked.amount}
                    // Once an amount is typed, it is an amount of this currency, whatever arrives in the envelope meanwhile.
                    onChange={(event) => onChange({ currency, amount: event.target.value })}
                    placeholder={step === 1 ? 'e.g., 5' : 'e.g., 5.00'}
                    step={step}
                    min={step}
                    disabled={disabled || !currency}
                />
            </div>
        </>
    );
}
