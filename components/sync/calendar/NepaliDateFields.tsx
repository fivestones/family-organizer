'use client';

import { Label } from '@/components/ui/label';
import { formatCommonBsMonthLabel, toDevanagariDigits } from '@/lib/calendar-display';
import { fromNepaliDay, monthDayName, nepaliDayName, nepaliMonthLength, NEPALI_MONTH_NAMES, NEPALI_YEARS, readNepali, toNepaliDay, type Day, type NepaliDay } from '@/lib/data';
import { cn } from '@/lib/utils';

// A Nepali date in the event form: the day it starts on, chosen in Bikram Samvat, and whether that is the date it keeps to.

export type KeepsTo = 'gregorian' | 'nepali';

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

/** Which of its two dates an event keeps to, should they come to differ. */
export function KeepsToChoice({ day, nepaliStart, keeps, onKeep }: { day: Day; nepaliStart: string; keeps: KeepsTo; onKeep: (keeps: KeepsTo) => void }) {
    const nepali = readNepali(nepaliStart);
    if (!nepali) return null;
    const choices: Array<[KeepsTo, string]> = [['gregorian', monthDayName(day)], ['nepali', nepaliDayName(nepali)]];
    return (
        <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium leading-none">Keeps to</legend>
            <div className="grid grid-cols-2 gap-2 pt-1">
                {choices.map(([calendar, name]) => (
                    <label
                        key={calendar}
                        className={cn(
                            'relative flex h-10 cursor-pointer items-center justify-center rounded-md border px-3 text-sm transition-colors focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2',
                            keeps === calendar ? 'border-primary bg-primary/10 font-medium' : 'border-input bg-background text-muted-foreground hover:bg-accent'
                        )}
                    >
                        <input type="radio" name="keepsTo" value={calendar} checked={keeps === calendar} onChange={() => onKeep(calendar)} className="sr-only" />
                        {name}
                    </label>
                ))}
            </div>
            {keeps === 'nepali' ? <p className="text-xs text-muted-foreground">If Nepal’s calendar turns out different, this moves with it.</p> : null}
        </fieldset>
    );
}
