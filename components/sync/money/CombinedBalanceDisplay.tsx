'use client';

import React from 'react';
import { ChevronsUpDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import { isMoney, type UnitDefinition } from '@/lib/data';
import type { CombinedBalance } from '@/lib/money';
import { formatBalances } from '@/lib/money-format';
import { cn } from '@/lib/utils';

interface CombinedBalanceDisplayProps {
    /** Everything held, in the order it is listed. */
    balances: Readonly<Record<string, number>>;
    displayCurrency: string;
    combined: CombinedBalance;
    /** The currencies the total can be shown in. */
    currencies: readonly string[];
    unitDefinitions: readonly UnitDefinition[];
    onCurrencyChange: (code: string) => void;
}

const listed = new Intl.ListFormat('en', { type: 'conjunction' });

/**
 * What a person holds: each balance and, when all of their money can be converted, one figure for the lot. With a
 * rate missing there is no such figure, and the line says which currency it is waiting for.
 */
export default function CombinedBalanceDisplay({ balances, displayCurrency, combined, currencies, unitDefinitions, onCurrencyChange }: CombinedBalanceDisplayProps) {
    const units = [...unitDefinitions];
    const entries = Object.entries(balances);
    const symbolOf = (code: string) => unitDefinitions.find((unit) => unit.code.toUpperCase() === code)?.symbol;
    const isComplete = combined.unrated.length === 0;

    return (
        <section className="space-y-1" data-testid="combined-balance">
            <h3 className="text-lg font-semibold">{isComplete ? 'Total Balance' : 'Balance'}</h3>
            <ScrollArea className="mt-1 whitespace-nowrap rounded-md border">
                <p className="font-medium" data-testid="balances">
                    {entries.map(([code, amount], index) => (
                        <React.Fragment key={code}>
                            {isMoney(code, unitDefinitions) ? (
                                <button
                                    type="button"
                                    onClick={() => onCurrencyChange(code)}
                                    className={cn(
                                        'rounded py-0.5 transition-colors hover:underline focus:underline focus:outline-none',
                                        isComplete && code === displayCurrency ? 'bg-primary/10 font-semibold text-primary' : 'hover:bg-muted'
                                    )}
                                    title={`Show total in ${code}`}
                                >
                                    {formatBalances({ [code]: amount }, units)}
                                </button>
                            ) : (
                                <span className="px-1 py-0.5">{formatBalances({ [code]: amount }, units)}</span>
                            )}
                            {index < entries.length - 1 && <span className="text-muted-foreground">, </span>}
                        </React.Fragment>
                    ))}
                    {entries.length === 0 && <span className="italic text-muted-foreground">No funds available yet.</span>}
                </p>

                {combined.total !== null && combined.lines.length > 0 && (
                    <div className="flex items-center space-x-1 text-sm">
                        <span className="text-muted-foreground">Combined, in</span>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    className="m-0 h-auto px-0 py-0.5 pl-0.5 font-semibold hover:bg-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                    aria-label={`Change combined balance display currency, currently ${displayCurrency}`}
                                >
                                    {symbolOf(displayCurrency) ? `${symbolOf(displayCurrency)} ${displayCurrency}` : displayCurrency}
                                    <ChevronsUpDown className="ml-1 h-3 w-3 shrink-0 opacity-50" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="start">
                                {currencies.map((code) => (
                                    <DropdownMenuItem key={code} onSelect={() => onCurrencyChange(code)} className={cn(code === displayCurrency && 'bg-accent')}>
                                        {symbolOf(code) ? `${code} (${symbolOf(code)})` : code}
                                    </DropdownMenuItem>
                                ))}
                            </DropdownMenuContent>
                        </DropdownMenu>
                        <span className="text-muted-foreground">:</span>
                        <Popover>
                            <PopoverTrigger asChild>
                                <button type="button" className="rounded py-0.5 font-semibold hover:bg-muted hover:underline focus:underline focus:outline-none" data-testid="combined-total">
                                    {formatBalances({ [displayCurrency]: combined.total }, units)}
                                </button>
                            </PopoverTrigger>
                            <PopoverContent className="w-auto p-2 text-xs" align="start">
                                <ul className="space-y-0.5">
                                    {combined.lines.map((line) => (
                                        <li key={line}>{line}</li>
                                    ))}
                                </ul>
                            </PopoverContent>
                        </Popover>
                    </div>
                )}
                {!isComplete && <p className="text-sm text-muted-foreground">No exchange rate for {listed.format(combined.unrated)} yet</p>}
                <ScrollBar orientation="horizontal" />
            </ScrollArea>
        </section>
    );
}
