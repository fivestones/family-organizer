'use client';

import React, { useMemo, useState } from 'react';
import { Check, ChevronsUpDown } from 'lucide-react';
import DefineUnitForm from '@/components/allowance/DefineUnitForm';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { currencyCodes, currencyName, isCurrencyCode, type UnitDefinition } from '@/lib/data';
import { currencyLabel } from '@/lib/money';
import { cn } from '@/lib/utils';

const DEFINE_NEW = '__DEFINE_NEW__';

interface CurrencySelectorProps {
    id?: string;
    value: string | null;
    onChange: (code: string) => void;
    /** What is offered before anything is typed, in this order. Typing finds every other currency there is. */
    choices: readonly string[];
    units: readonly UnitDefinition[];
    /** Only money: no stars, and nothing new to define. */
    moneyOnly?: boolean;
    disabled?: boolean;
    placeholder?: string;
}

/** Picks a currency or a unit: one the family uses, any other currency by its code or name, or a new unit. */
export default function CurrencySelector({ id, value, onChange, choices, units, moneyOnly = false, disabled = false, placeholder = 'Select or type unit...' }: CurrencySelectorProps) {
    const [isOpen, setIsOpen] = useState(false);
    const [search, setSearch] = useState('');
    const [isDefining, setIsDefining] = useState(false);

    const others = useMemo(() => {
        const offered = new Set(choices);
        return currencyCodes()
            .filter((code) => !offered.has(code))
            .map((code) => ({ code, name: currencyName(code, units) }));
    }, [choices, units]);

    const choose = (code: string) => {
        setIsOpen(false);
        if (code === DEFINE_NEW) setIsDefining(true);
        else onChange(code);
    };

    const item = (code: string, label: string, name: string) => (
        <CommandItem key={code} value={code} keywords={[name]} onSelect={() => choose(code)}>
            <Check className={cn('mr-2 h-4 w-4', value === code ? 'opacity-100' : 'opacity-0')} />
            {label}
        </CommandItem>
    );

    return (
        <>
            <Popover
                open={isOpen}
                onOpenChange={(open) => {
                    setIsOpen(open);
                    if (open) {
                        setSearch('');
                        return;
                    }
                    // Someone who types a whole code and moves on to the next field has said which they mean.
                    const typed = search.trim().toUpperCase();
                    if (!moneyOnly && (choices.includes(typed) || isCurrencyCode(typed))) onChange(typed);
                }}
                modal
            >
                <PopoverTrigger asChild>
                    <Button id={id} type="button" variant="outline" role="combobox" aria-expanded={isOpen} className="w-full justify-between font-normal" disabled={disabled}>
                        <span className="truncate">{value ? currencyLabel(value, units) : placeholder}</span>
                        <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                    </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[--radix-popover-trigger-width] max-h-[--radix-popover-content-available-height] p-0">
                    <Command>
                        <CommandInput placeholder="Type or select..." value={search} onValueChange={setSearch} />
                        <CommandList>
                            <CommandEmpty>No unit found.</CommandEmpty>
                            <CommandGroup>{choices.map((code) => item(code, currencyLabel(code, units), currencyName(code, units)))}</CommandGroup>
                            {(moneyOnly || search.trim()) && (
                                <CommandGroup heading="Other currencies">{others.map(({ code, name }) => item(code, currencyLabel(code, units), name))}</CommandGroup>
                            )}
                            {!moneyOnly && (
                                <CommandGroup forceMount>
                                    <CommandItem forceMount value={DEFINE_NEW} onSelect={() => choose(DEFINE_NEW)} className="italic text-primary">
                                        <Check className="mr-2 h-4 w-4 opacity-0" />
                                        Define New Unit...
                                    </CommandItem>
                                </CommandGroup>
                            )}
                        </CommandList>
                    </Command>
                </PopoverContent>
            </Popover>

            {!moneyOnly && (
                <DefineUnitForm
                    isOpen={isDefining}
                    onClose={() => setIsDefining(false)}
                    onUnitDefined={(code) => {
                        setIsDefining(false);
                        onChange(code);
                    }}
                />
            )}
        </>
    );
}
