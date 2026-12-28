'use client';

import { Fragment, useId } from 'react';
import { ChevronDown, ChevronRight, ChevronUp, ListFilter, X } from 'lucide-react';
import { authorsIn, chooseFrom, countOf, filterOn, inMessages, isNarrowed, type FilterRead, type MessageFilter } from '@/lib/data';
import { cn } from '@/lib/utils';
import type { People } from './people';

const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-[#2C6BED]';

interface FilterProps {
    filter: MessageFilter;
    read: FilterRead;
    people: People;
    onChange: (filter: MessageFilter | null) => void;
}

interface FilterBarProps extends FilterProps {
    /** The match being looked at in the conversation, counted from the oldest, or 0. */
    place: number;
    /** To the match before or after it. */
    onStep: (by: -1 | 1) => void;
    isOpen: boolean;
    onToggle: () => void;
}

/** Over a conversation that is filtered: what it shows, the way through the matches, and the way out of it. */
export function FilterBar({ filter, read, people, onChange, place, onStep, isOpen, onToggle }: FilterBarProps) {
    const isOn = isNarrowed(filter);
    const total = read.ids.length;
    const arrow = cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#1B1B1B] hover:bg-black/5 disabled:opacity-35 disabled:hover:bg-transparent', FOCUS);
    return (
        <div className="flex min-h-[44px] shrink-0 items-center gap-1 border-b border-[#D3E0FB] bg-[#E3ECFD] py-1 pl-2 pr-1.5 sm:pl-4 sm:pr-3" role="group" aria-label="Filter">
            <button type="button" aria-expanded={isOpen} onClick={onToggle} className={cn('flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1.5 py-1 text-left hover:bg-black/5', FOCUS)}>
                <ListFilter className="h-4 w-4 shrink-0 text-[#2C6BED]" aria-hidden />
                <span className="min-w-0 truncate text-sm text-[#5E5E5E]" aria-live="polite">
                    {isOn ? (
                        <>
                            <span className="font-semibold text-[#1B1B1B]">{read.name}</span>
                            {filter.authorId ? ` from ${people.called(filter.authorId)}` : ''}
                            {read.isLoading ? '' : ` · ${inMessages(total)}`}
                        </>
                    ) : (
                        <span className="font-semibold text-[#1B1B1B]">Show messages about…</span>
                    )}
                </span>
                <ChevronDown className={cn('h-4 w-4 shrink-0 text-[#5E5E5E] transition-transform motion-reduce:transition-none', isOpen && 'rotate-180')} aria-hidden />
            </button>
            {isOn && !filter.isAlone && total > 0 ? (
                <>
                    <span className="shrink-0 px-1 text-xs tabular-nums text-[#5E5E5E]" aria-live="polite">
                        {place > 0 ? `${place} of ${total}` : `${total} found`}
                    </span>
                    <button type="button" aria-label="The match before" disabled={place === 1} onClick={() => onStep(-1)} className={arrow}>
                        <ChevronUp className="h-[18px] w-[18px]" />
                    </button>
                    <button type="button" aria-label="The match after" disabled={place === total} onClick={() => onStep(1)} className={arrow}>
                        <ChevronDown className="h-[18px] w-[18px]" />
                    </button>
                </>
            ) : null}
            <button type="button" aria-label="Stop filtering" onClick={() => onChange(null)} className={arrow}>
                <X className="h-4 w-4" />
            </button>
        </div>
    );
}

/** What to show: a line for each way up from a thing, and every step on it says how many messages it has. */
export function FilterPanel({ filter, read, people, onChange, onClose }: FilterProps & { onClose: () => void }) {
    const who = useId();
    const isOn = isNarrowed(filter);
    const mode = (isAlone: boolean, name: string) => (
        <button
            type="button"
            aria-pressed={filter.isAlone === isAlone}
            onClick={() => onChange({ ...filter, isAlone })}
            className={cn('h-8 rounded-full px-3.5 text-[13px] font-medium', filter.isAlone === isAlone ? 'bg-white text-[#1B1B1B] shadow-sm' : 'text-[#5E5E5E] hover:text-[#1B1B1B]', FOCUS)}
        >
            {name}
        </button>
    );
    return (
        <section aria-label="Show messages about" className="max-h-[min(60%,26rem)] shrink-0 overflow-y-auto border-b border-[#E9E9E9] bg-white px-3.5 py-3 shadow-sm sm:px-5">
            <div className="flex min-h-8 items-center justify-between gap-3">
                <h3 className="text-[15px] font-semibold text-[#1B1B1B]">Show messages about</h3>
                {filter.thing ? (
                    <button type="button" onClick={() => onChange({ ...filterOn(null), withInside: filter.withInside, authorId: filter.authorId })} className={cn('rounded-md px-1.5 py-1 text-[13px] font-medium text-[#2C6BED] hover:underline', FOCUS)}>
                        Something else
                    </button>
                ) : null}
            </div>
            <div className="mt-1.5 flex flex-col gap-2.5">
                {read.lines.map((line) => (
                    <div key={line.name} role="group" aria-label={line.name} className="grid items-center gap-x-3 gap-y-1 sm:grid-cols-[88px_minmax(0,1fr)]">
                        <span className="text-[13px] text-[#5E5E5E]">{line.name}</span>
                        <div className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-1.5">
                            {line.choices.map(({ step, name, count }, index) => {
                                const isChosen = filter.step === step;
                                return (
                                    <Fragment key={step}>
                                        {line.isWay && index > 0 ? <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#9A9A9A]" aria-hidden /> : null}
                                        <button
                                            type="button"
                                            aria-pressed={isChosen}
                                            aria-label={`${name}, ${inMessages(count)}`}
                                            onClick={() => onChange(chooseFrom(filter, line, step))}
                                            className={cn(
                                                'flex h-8 min-w-0 max-w-full items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium',
                                                isChosen ? 'border-[#2C6BED] bg-[#E3ECFD] text-[#1B1B1B]' : 'border-[#D9D9D9] text-[#1B1B1B] hover:bg-[#F6F6F6]',
                                                count === 0 && !isChosen && 'text-[#6E6E6E]',
                                                !line.isWay && index > 0 && 'ml-1',
                                                FOCUS
                                            )}
                                        >
                                            <span className="truncate">{name}</span>
                                            <span className={cn('shrink-0 text-xs tabular-nums', isChosen ? 'text-[#2C6BED]' : 'text-[#5E5E5E]')}>{countOf(count)}</span>
                                        </button>
                                    </Fragment>
                                );
                            })}
                        </div>
                    </div>
                ))}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2.5 border-t border-[#E9E9E9] pt-3">
                <label className="flex cursor-pointer items-center gap-2 text-sm text-[#1B1B1B]">
                    <input type="checkbox" checked={filter.withInside} onChange={(event) => onChange({ ...filter, withInside: event.target.checked })} className="h-4 w-4 accent-[#2C6BED]" />
                    Include everything in it
                </label>
                <span className="flex items-center gap-2 text-sm">
                    <label htmlFor={who} className="text-[#5E5E5E]">
                        From
                    </label>
                    <select id={who} value={filter.authorId ?? ''} onChange={(event) => onChange({ ...filter, authorId: event.target.value || null })} className={cn('h-8 rounded-lg border border-[#D9D9D9] bg-white px-2 text-base text-[#1B1B1B] sm:text-sm', FOCUS)}>
                        <option value="">Anyone</option>
                        {authorsIn(read.outline).map((id) => (
                            <option key={id} value={id}>
                                {people.called(id)}
                            </option>
                        ))}
                    </select>
                </span>
                {isOn ? (
                    <span role="group" aria-label="How to show them" className="flex rounded-full bg-[#F0F0F0] p-0.5">
                        {mode(true, 'Only these')}
                        {mode(false, 'In the conversation')}
                    </span>
                ) : null}
                <button type="button" onClick={onClose} className={cn('ml-auto h-8 rounded-full bg-[#2C6BED] px-4 text-[13px] font-semibold text-white hover:bg-[#1851B4] focus-visible:ring-offset-2', FOCUS)}>
                    {isOn ? `Show ${inMessages(read.ids.length)}` : 'Close'}
                </button>
            </div>
        </section>
    );
}
