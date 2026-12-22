'use client';

import React, { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/components/ui/use-toast';
import { saveSetting, useCurrencies, useSetting, useUnitDefinitions } from '@/lib/data';
import CurrencySelector from '../money/CurrencySelector';

const TOGGLES = [
    { code: 'USD', name: 'United States Dollar (USD)', description: 'Track allowances in USD' },
    { code: 'NPR', name: 'Nepali Rupee (NPR)', description: 'Track allowances in Nepali Rupees' },
];

/** The currency every money form starts from, and the others the family uses beside it. */
export default function CurrencySettings() {
    const { toast } = useToast();
    const { data: currencies, isLoading: isLoadingCurrencies } = useCurrencies();
    const { data: units } = useUnitDefinitions();
    const { data: enabled, isLoading, error } = useSetting('enabledCurrencies');
    // The one a parent tried to turn off when it was the last one on.
    const [lastOne, setLastOne] = useState<string | null>(null);

    const saving = (save: Promise<void>) =>
        save.catch((cause) => {
            console.error('Error updating currency settings:', cause);
            toast({ title: 'Error', description: 'Failed to update currency settings.', variant: 'destructive' });
        });

    const toggle = (code: string) => {
        const next = enabled.includes(code) ? enabled.filter((other) => other !== code) : [...enabled, code];
        setLastOne(next.length === 0 ? code : null);
        if (next.length > 0) void saving(saveSetting('enabledCurrencies', next));
    };

    if (isLoading || isLoadingCurrencies) return <div>Loading...</div>;
    if (error) return <div>Error loading settings: {error.message}</div>;

    return (
        <Card className="w-full max-w-2xl">
            <CardHeader>
                <CardTitle>Currency Settings</CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
                <div className="flex flex-col gap-3 border-b pb-6 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-0.5">
                        <Label htmlFor="main-currency">Main currency</Label>
                        <p className="text-sm text-muted-foreground">
                            Every money form starts here, and balances list it first.
                            {!currencies.isChosen && ' Suggested for now. Choose one to keep it.'}
                        </p>
                    </div>
                    <div className="w-full shrink-0 sm:w-64">
                        <CurrencySelector
                            id="main-currency"
                            value={currencies.main}
                            onChange={(code) => void saving(saveSetting('mainCurrency', code))}
                            choices={currencies.money}
                            units={units}
                            moneyOnly
                        />
                    </div>
                </div>
                {TOGGLES.map(({ code, name, description }) => (
                    <div key={code} className="space-y-2">
                        <div className="flex items-center justify-between">
                            <div className="space-y-0.5">
                                <Label htmlFor={`${code.toLowerCase()}-toggle`}>{name}</Label>
                                <div className="text-sm text-muted-foreground">{description}</div>
                            </div>
                            <Switch id={`${code.toLowerCase()}-toggle`} checked={enabled.includes(code)} onCheckedChange={() => toggle(code)} />
                        </div>
                        {lastOne === code && (
                            <p role="status" className="text-sm text-amber-600 dark:text-amber-500">
                                Must keep at least one currency enabled
                            </p>
                        )}
                    </div>
                ))}
            </CardContent>
        </Card>
    );
}
