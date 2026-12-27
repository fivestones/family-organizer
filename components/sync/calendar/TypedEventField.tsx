'use client';

import React from 'react';
import { CalendarDays, Clock, Repeat, Tag, UserRound, X, type LucideIcon } from 'lucide-react';
import { Input } from '@/components/ui/input';
import type { TypedPart } from '@/lib/data';

const ICONS: Record<TypedPart['kind'], LucideIcon> = { date: CalendarDays, time: Clock, repeat: Repeat, people: UserRound, tag: Tag };

interface TypedEventFieldProps {
    words: string;
    /** What was read in the words, each of which can be clicked to be only words again. */
    parts: TypedPart[];
    /** What can be said here, shown while nothing is. */
    example: string;
    disabled?: boolean;
    inputRef?: React.Ref<HTMLInputElement>;
    onChange: (words: string) => void;
    onLeaveOut: (text: string) => void;
}

/** An event in plain words, which fill in the rest of its form. */
export function TypedEventField({ words, parts, example, disabled, inputRef, onChange, onLeaveOut }: TypedEventFieldProps) {
    return (
        <div className="space-y-2">
            <Input
                ref={inputRef}
                aria-label="Describe the event"
                aria-describedby="typed-event-hint"
                value={words}
                disabled={disabled}
                onChange={(event) => onChange(event.target.value)}
                placeholder={example}
                autoComplete="off"
                className="h-12 rounded-xl border-sky-300 bg-sky-50/70 px-4 text-base font-medium text-slate-900 placeholder:font-normal placeholder:text-slate-500 focus-visible:ring-sky-400"
            />
            {parts.length > 0 ? (
                <ul aria-label="Read from your words" className="flex flex-wrap gap-1.5">
                    {parts.map(({ kind, text }, index) => {
                        const Icon = ICONS[kind];
                        return (
                            <li key={`${kind}-${text}-${index}`}>
                                <button
                                    type="button"
                                    disabled={disabled}
                                    onClick={() => onLeaveOut(text)}
                                    aria-label={`Leave “${text}” as words`}
                                    className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-100 px-2.5 py-1 text-xs font-semibold text-sky-900 transition-colors hover:bg-sky-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                                >
                                    <Icon className="h-3.5 w-3.5 shrink-0 text-sky-700" aria-hidden />
                                    <span>{text}</span>
                                    <X className="h-3 w-3 shrink-0 text-sky-700" aria-hidden />
                                </button>
                            </li>
                        );
                    })}
                </ul>
            ) : null}
            <p id="typed-event-hint" className={parts.length > 0 ? 'sr-only' : 'text-xs text-muted-foreground'}>
                {words.trim() ? 'Add a day, a time, “every week”, “for” someone or a #tag.' : 'Say it all at once, or fill in what is below.'}
            </p>
        </div>
    );
}
