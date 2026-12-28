'use client';

import { CalendarDays, CheckSquare, ListChecks, ListTodo, Paperclip, Pin, Wallet, X, type LucideIcon } from 'lucide-react';
import type { Thing, ThingKind, ThingPage } from '@/lib/data';
import { cn } from '@/lib/utils';
import { useHold } from './useHold';

const PAGE_ICONS: Record<ThingPage, LucideIcon> = { tasks: ListTodo, chores: CheckSquare, calendar: CalendarDays, money: Wallet };
const KIND_ICONS: Record<Exclude<ThingKind, 'all'>, LucideIcon> = { series: ListTodo, task: ListChecks, task_file: Paperclip, chore: CheckSquare, chore_on: CheckSquare, event: CalendarDays, event_on: CalendarDays };

export function ThingIcon({ thing, className }: { thing: Pick<Thing, 'kind' | 'id'>; className?: string }) {
    const Icon = thing.kind === 'all' ? PAGE_ICONS[thing.id as ThingPage] : thing.kind ? KIND_ICONS[thing.kind] : Pin;
    return <Icon className={cn('h-4 w-4 shrink-0', className)} aria-hidden />;
}

const LOOKS = {
    /** On someone's own message, on another's, and over the field for the next one. */
    own: { whole: 'bg-white/20 text-white', under: 'text-white/80' },
    other: { whole: 'bg-white/75 text-[#1B1B1B]', under: 'text-[#5E5E5E]' },
    field: { whole: 'bg-[#E3ECFD] text-[#1B1B1B]', under: 'text-[#5E5E5E]' },
} as const;

/**
 * What a message is about: its name, and under it where it belongs and how it stands. It opens it, where there is anything
 * to open. Holding it, or a right click, does `onHold`.
 */
export function ThingLabel({ thing, look, onOpen, onHold, onTakeOff }: { thing: Thing; look: keyof typeof LOOKS; onOpen?: () => void; onHold?: () => void; onTakeOff?: () => void }) {
    const held = useHold(onHold);
    const { whole, under } = LOOKS[look];
    const inside = (
        <>
            <ThingIcon thing={thing} className={cn(look === 'field' && 'text-[#2C6BED]', look === 'other' && 'text-[#5E5E5E]')} />
            <span className="min-w-0 flex-1 text-left">
                <span className={cn('block truncate text-[13px] font-semibold leading-[17px]', thing.isDeleted && 'line-through decoration-1')}>{thing.name}</span>
                {thing.under ? <span className={cn('block truncate text-xs leading-4', under)}>{thing.under}</span> : null}
            </span>
        </>
    );
    const row = 'flex min-w-0 items-center gap-2 py-1.5 pl-2.5 pr-2.5';
    return (
        <span className={cn('flex min-w-0 max-w-full items-center rounded-[10px]', onHold && 'select-none [-webkit-touch-callout:none]', whole)} data-testid="about" {...held}>
            {thing.opens && onOpen ? (
                <button type="button" onClick={onOpen} aria-label={`About ${thing.name}. Open it`} className={cn(row, 'flex-1 rounded-[10px] outline-none hover:bg-black/5 focus-visible:ring-2 focus-visible:ring-[#2C6BED]')}>
                    {inside}
                </button>
            ) : (
                <span className={cn(row, 'flex-1')}>{inside}</span>
            )}
            {onTakeOff ? (
                <button type="button" onClick={onTakeOff} aria-label={`Not about ${thing.name}`} className="mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#5E5E5E] outline-none hover:bg-black/5 focus-visible:ring-2 focus-visible:ring-[#2C6BED]">
                    <X className="h-4 w-4" />
                </button>
            ) : null}
        </span>
    );
}
