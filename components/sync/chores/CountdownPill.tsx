'use client';

import React from 'react';
import { cn } from '@/lib/utils';
import type { CountdownSlot } from '@/lib/data';
import { useNow } from '../useNow';
import { countdownPill, type PillState } from './countdown-pill';

interface CountdownPillProps {
    slot: CountdownSlot;
    className?: string;
}

const STATE_STYLES: Record<PillState, string> = {
    upcoming: 'bg-slate-100 text-slate-600 border-slate-200',
    active: 'bg-amber-100 text-amber-800 border-amber-300 animate-pulse',
    over: 'bg-red-100 text-red-700 border-red-300 animate-pulse',
    late: 'bg-red-50 text-red-700 border-red-200',
    done: 'bg-emerald-100 text-emerald-700 border-emerald-200',
};

const STATE_ICONS: Record<PillState, string> = { upcoming: '', active: '⏱', over: '⚠️', late: '', done: '✓' };

export default function CountdownPill({ slot, className }: CountdownPillProps) {
    const pill = countdownPill(slot, useNow(1000));
    if (!pill) return null;
    const { state, text } = pill;
    return (
        <span
            className={cn(
                'inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full whitespace-nowrap flex-shrink-0 border font-medium tabular-nums',
                STATE_STYLES[state],
                className,
            )}
            title={`${slot.scheduleType} · ${slot.durationSecs}s duration · ends ${new Date(slot.deadlineMs ?? slot.countdownEndMs).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`}
        >
            {STATE_ICONS[state] && <span aria-hidden>{STATE_ICONS[state]}</span>}
            {text}
        </span>
    );
}
