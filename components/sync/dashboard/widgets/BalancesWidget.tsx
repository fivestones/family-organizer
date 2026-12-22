'use client';

import React, { useMemo } from 'react';
import { Wallet2 } from 'lucide-react';
import { currencyName, useCurrencies, useEnvelopes, useUnitDefinitions } from '@/lib/data';
import { formatBalances } from '@/lib/money-format';
import { buildMemberTotalBalances } from '@/components/sync/dashboard/dashboard-utils';
import type { WidgetProps } from './types';
import { registerWidget } from './widget-store';
import WidgetShell from './WidgetShell';


function BalancesWidget({ memberId }: WidgetProps) {
    const { data: envelopes } = useEnvelopes(memberId);

    // The member's envelopes that are in use, which are what their balance is.
    const member = useMemo(() => ({ id: memberId, name: '', allowanceEnvelopes: envelopes }), [envelopes, memberId]);

    const { data: unitDefinitions } = useUnitDefinitions();
    const { main } = useCurrencies().data;

    const entries = useMemo(() => Object.entries(buildMemberTotalBalances(member, main)), [main, member]);

    return (
        <WidgetShell meta={BALANCES_META}>
            {entries.length === 0 ? (
                <p className="text-sm text-slate-500">No balances.</p>
            ) : (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {entries.map(([currency, amount]) => (
                        <div key={currency} className="rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2">
                            <p className="text-[10px] uppercase tracking-wide text-slate-500">{currencyName(currency, unitDefinitions)}</p>
                            <p className="text-lg font-semibold text-slate-900">{formatBalances({ [currency]: amount }, unitDefinitions)}</p>
                        </div>
                    ))}
                </div>
            )}
        </WidgetShell>
    );
}

const BALANCES_META = {
    id: 'balances',
    label: 'Balances',
    icon: Wallet2,
    defaultSize: { colSpan: 1 as const },
    defaultEnabled: false,
    defaultOrder: 6,
    description: 'Multi-currency envelope balance totals',
};

registerWidget({ meta: BALANCES_META, component: BalancesWidget });
