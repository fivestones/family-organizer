'use client';

import { Label } from '@/components/ui/label';
import { formatCommonBsMonthLabel, toDevanagariDigits } from '@/lib/calendar-display';
import { fromNepaliDay, keepsToChoices, keepsToHint, keepsToOf, nepaliMonthLength, NEPALI_MONTH_NAMES, NEPALI_YEARS, toNepaliDay, type Day, type KeepsTo, type NepaliDay, type NepaliKeeping } from '@/lib/data';
import { cn } from '@/lib/utils';

// A Nepali date in the event form: the day it starts on, chosen in Bikram Samvat, and whether that is the date it keeps to.

const YEARS = Array.from({ length: NEPALI_YEARS[1] - NEPALI_YEARS[0] + 1 }, (_, index) => NEPALI_YEARS[0] + index);
const SELECT = 'flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm';

/** `day` in Bikram Samvat, to be changed there. Nothing for a day there is no Nepali calendar for. */
export function NepaliStartDate({ day, onPick }: { day: Day; onPick: (day: Day) => void }) {
    const shown = toNepaliDay(day);
    if (!shown) return null;
    const pick = (changed: Partial<NepaliDay>) => {
        const next = { ...shown, ...changed };
        // The 32nd, in a month without one, is its last day.
        const picked = fromNepaliDay({ ...next, date: Math.min(next.date, nepaliMonthLength(next.year, next.month) ?? next.date) });
        if (picked) onPick(picked);
    };
    return (
        <div role="group" aria-labelledby="nepali-start-date">
            <Label id="nepali-start-date">In Bikram Samvat</Label>
            <div className="grid grid-cols-[minmax(0,1fr)_4.5rem_5.5rem] gap-2">
                <select aria-label="Nepali month" value={shown.month} onChange={(event) => pick({ month: Number(event.target.value) })} className={SELECT}>
                    {NEPALI_MONTH_NAMES.map((name, month) => (
                        <option key={name} value={month}>
                            {formatCommonBsMonthLabel(month)}
                        </option>
                    ))}
                </select>
                <select aria-label="Nepali day" value={shown.date} onChange={(event) => pick({ date: Number(event.target.value) })} className={SELECT}>
                    {Array.from({ length: nepaliMonthLength(shown.year, shown.month) ?? 0 }, (_, index) => (
                        <option key={index} value={index + 1}>
                            {toDevanagariDigits(index + 1)}
                        </option>
                    ))}
                </select>
                <select aria-label="Nepali year" value={shown.year} onChange={(event) => pick({ year: Number(event.target.value) })} className={SELECT}>
                    {YEARS.map((year) => (
                        <option key={year} value={year}>
                            {toDevanagariDigits(year)}
                        </option>
                    ))}
                </select>
            </div>
        </div>
    );
}

/** Which of its dates an event keeps to, should they come to differ. `nepaliStart` is the Nepali one it does keep to, if it does. */
export function KeepsToChoice({ day, keeping, nepaliStart, onKeep }: { day: Day; keeping: NepaliKeeping; nepaliStart: string | null; onKeep: (keeps: KeepsTo) => void }) {
    const kept = keepsToOf(nepaliStart);
    const choices = keepsToChoices(day, keeping);
    return (
        <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium leading-none">Keeps to</legend>
            <div className={cn('grid gap-2 pt-1', choices.length > 2 ? 'grid-cols-2 sm:grid-cols-[1fr_1fr_1.5fr]' : 'grid-cols-2')}>
                {choices.map(({ keeps, name }) => (
                    <label
                        key={keeps}
                        className={cn(
                            'relative flex h-10 cursor-pointer items-center justify-center rounded-md border px-3 text-sm transition-colors focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2',
                            keeps === kept ? 'border-primary bg-primary/10 font-medium' : 'border-input bg-background text-muted-foreground hover:bg-accent',
                            keeps === 'nepaliLast' && 'col-span-2 sm:col-span-1'
                        )}
                    >
                        <input type="radio" name="keepsTo" value={keeps} checked={keeps === kept} onChange={() => onKeep(keeps)} className="sr-only" />
                        {name}
                    </label>
                ))}
            </div>
            {nepaliStart ? <p className="text-xs text-muted-foreground">{keepsToHint(nepaliStart)}</p> : null}
        </fieldset>
    );
}
