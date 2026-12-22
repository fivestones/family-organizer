'use client';

import React from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Switch } from '@/components/ui/switch';
import { addDays, dayName, daysBetween, formatDay, isDay, type Day } from '@/lib/data';
import { cn } from '@/lib/utils';
import type { EnteredDates } from './time-off-jobs';

// Which days a time off is: one stretch, a stretch that comes round again, or for someone who visits, the days they are
// here in each cycle.

export interface DatesDraft {
    firstDay: Day;
    returnDay: Day;
    repeatWeeks: number | null;
    /** It is the days they are here that are chosen, and they are away on the others. */
    visits: boolean;
    /** Those days, in any one cycle. */
    here: readonly Day[];
    /** Empty while it goes on. */
    lastDay: Day | '';
    fromAfternoon: boolean;
}

const selectClass = 'h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** The days they are here, as days of the first cycle. Moving the first day leaves the pattern where it is in the calendar. */
function hereIn({ firstDay, repeatWeeks, here }: DatesDraft): Day[] {
    if (!isDay(firstDay) || !repeatWeeks) return [];
    const length = repeatWeeks * 7;
    return Array.from(new Set(here.map((day) => addDays(firstDay, ((daysBetween(firstDay, day) % length) + length) % length)))).sort();
}

export const enteredAs = ({ firstDay, returnDay, repeatWeeks, daysHere, lastDay, fromAfternoon }: EnteredDates): DatesDraft => ({
    firstDay,
    returnDay,
    repeatWeeks,
    visits: daysHere.length > 0,
    here: daysHere,
    lastDay: lastDay ?? '',
    fromAfternoon,
});

/** The dates as they are saved. */
export function datesOf(draft: DatesDraft): EnteredDates {
    const { firstDay, returnDay, repeatWeeks, visits, lastDay, fromAfternoon } = draft;
    if (!repeatWeeks) return { firstDay, returnDay, repeatWeeks: null, daysHere: [], lastDay: null, fromAfternoon: false };
    return {
        firstDay,
        returnDay: visits && isDay(firstDay) ? addDays(firstDay, repeatWeeks * 7) : returnDay,
        repeatWeeks,
        daysHere: visits ? hereIn(draft) : [],
        lastDay: lastDay || null,
        fromAfternoon,
    };
}

/** Whether two repeats fall on the same days, however long each goes on. */
export const sameDays = (left: EnteredDates, right: EnteredDates) =>
    left.firstDay === right.firstDay &&
    left.returnDay === right.returnDay &&
    left.repeatWeeks === right.repeatWeeks &&
    left.fromAfternoon === right.fromAfternoon &&
    [...left.daysHere].sort().join() === [...right.daysHere].sort().join();

/** What is still wrong with the dates, or `null`. */
export function problemWith(draft: DatesDraft, name: string, today: Day): string | null {
    const { firstDay, returnDay, repeatWeeks, visits, lastDay } = draft;
    if (!isDay(firstDay)) return 'Choose the first day.';
    if (repeatWeeks && visits) {
        const here = hereIn(draft).length;
        if (here === 0) return `Choose the days ${name} is here.`;
        if (here === repeatWeeks * 7) return `Leave out the days ${name} is away.`;
    } else {
        if (!isDay(returnDay) || returnDay <= firstDay) return `The day ${name} is back must come after the first day off.`;
        const again = repeatWeeks && addDays(firstDay, repeatWeeks * 7);
        if (again && returnDay >= again) return `${name} must be back before the time off comes round again on ${dayName(again, 'short', { today })}.`;
    }
    if (repeatWeeks && lastDay && (!isDay(lastDay) || lastDay < firstDay)) return 'The last day must not come before the first.';
    return null;
}

const REPEATS: ReadonlyArray<[string, string]> = [
    ['', 'Does not repeat'],
    ['1', 'Every week'],
    ['2', 'Every other week'],
    ['3', 'Every 3 weeks'],
    ['4', 'Every 4 weeks'],
];

interface TimeOffDatesProps {
    draft: DatesDraft;
    change: (part: Partial<DatesDraft>) => void;
    name: string;
    disabled: boolean;
}

export default function TimeOffDates({ draft, change, name, disabled }: TimeOffDatesProps) {
    const { firstDay, returnDay, repeatWeeks, lastDay, fromAfternoon } = draft;
    const visits = Boolean(repeatWeeks) && draft.visits;

    const repeat = (value: string) => {
        const weeks = value ? Number(value) : null;
        // One day off is what the form starts with. Away again and again is mostly a week at a time.
        const untouched = weeks && weeks > 1 && !repeatWeeks && isDay(firstDay) && returnDay === addDays(firstDay, 1);
        change({ repeatWeeks: weeks, ...(untouched && { returnDay: addDays(firstDay, 7) }) });
    };

    return (
        <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                    <Label htmlFor="time-off-first">{visits ? 'Starting on' : 'First day off'}</Label>
                    <Input
                        id="time-off-first"
                        type="date"
                        value={firstDay}
                        disabled={disabled}
                        onChange={(event) => {
                            const day = event.target.value;
                            change({ firstDay: day, ...(isDay(day) && isDay(returnDay) && returnDay <= day && { returnDay: addDays(day, 1) }) });
                        }}
                    />
                </div>
                {visits ? null : (
                    <div className="space-y-1.5">
                        <Label htmlFor="time-off-back">Back on</Label>
                        <Input id="time-off-back" type="date" value={returnDay} disabled={disabled} onChange={(event) => change({ returnDay: event.target.value })} />
                    </div>
                )}
                <div className="space-y-1.5">
                    <Label htmlFor="time-off-repeats">Repeats</Label>
                    <select id="time-off-repeats" className={selectClass} value={repeatWeeks ?? ''} disabled={disabled} onChange={(event) => repeat(event.target.value)}>
                        {REPEATS.map(([value, label]) => (
                            <option key={value} value={value}>
                                {label}
                            </option>
                        ))}
                    </select>
                </div>
                {repeatWeeks ? (
                    <div className="space-y-1.5">
                        <Label htmlFor="time-off-last">Last day (optional)</Label>
                        <Input id="time-off-last" type="date" value={lastDay} disabled={disabled} onChange={(event) => change({ lastDay: event.target.value })} />
                    </div>
                ) : null}
            </div>

            {repeatWeeks ? (
                <>
                    <RadioGroup
                        aria-label={`How ${name}’s days are chosen`}
                        className="flex flex-wrap gap-x-6 gap-y-2"
                        disabled={disabled}
                        value={visits ? 'here' : 'away'}
                        onValueChange={(value) => change({ visits: value === 'here' })}
                    >
                        <div className="flex items-center gap-2">
                            <RadioGroupItem id="time-off-away" value="away" />
                            <Label htmlFor="time-off-away">Away from the first day until back</Label>
                        </div>
                        <div className="flex items-center gap-2">
                            <RadioGroupItem id="time-off-here" value="here" />
                            <Label htmlFor="time-off-here">Only here on some days</Label>
                        </div>
                    </RadioGroup>
                    {visits ? <DaysHere draft={draft} change={change} weeks={repeatWeeks} disabled={disabled} /> : null}
                    <div className="flex items-start justify-between gap-4 rounded-lg border p-3">
                        <div>
                            <Label htmlFor="time-off-afternoon">{name} leaves and comes back in the afternoon</Label>
                            <p className="mt-1 text-xs text-muted-foreground">
                                {visits
                                    ? `Choose the nights ${name} is here. Morning jobs the day after are still ${name}’s.`
                                    : `Morning jobs on the first day off are still ${name}’s. Those on the day back are not.`}
                            </p>
                        </div>
                        <Switch id="time-off-afternoon" checked={fromAfternoon} disabled={disabled} onCheckedChange={(checked) => change({ fromAfternoon: checked })} />
                    </div>
                </>
            ) : null}
        </div>
    );
}

/** The days of the first cycle to choose from, a week to a row. */
function DaysHere({ draft, change, weeks, disabled }: Pick<TimeOffDatesProps, 'draft' | 'change' | 'disabled'> & { weeks: number }) {
    const { firstDay } = draft;
    if (!isDay(firstDay)) return null;
    const here = hereIn(draft);
    const days = Array.from({ length: weeks * 7 }, (_, index) => addDays(firstDay, index));
    return (
        <div role="group" aria-label={draft.fromAfternoon ? 'Nights here' : 'Days here'} className="grid grid-cols-7 gap-1 sm:gap-1.5">
            {days.map((day) => {
                const on = here.includes(day);
                return (
                    <button
                        key={day}
                        type="button"
                        aria-pressed={on}
                        aria-label={dayName(day, 'full')}
                        disabled={disabled}
                        onClick={() => change({ here: on ? here.filter((each) => each !== day) : [...here, day] })}
                        className={cn(
                            'flex min-h-11 flex-col items-center justify-center rounded-md border text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50',
                            on ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-background text-muted-foreground hover:bg-muted'
                        )}
                    >
                        <span>{formatDay(day, { weekday: 'short' })}</span>
                        <span className="text-sm font-medium tabular-nums">{formatDay(day, { day: 'numeric' })}</span>
                    </button>
                );
            })}
        </div>
    );
}
