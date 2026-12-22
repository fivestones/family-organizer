'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { addDays, dayToDate, formatDay, type Day } from '@/lib/data';

// The old app's date strip, drawn the same, over the family's days. A day is a `YYYY-MM-DD` key and the strip steps
// through keys, so each card is the next civil day whatever the clock does: the old strip stepped through instants and,
// west of UTC, lost a day where the clocks went back.

interface DateCarouselProps {
    /** The day in the middle, highlighted. */
    day: Day;
    /** The family's today, in bold. */
    today: Day;
    onSelect: (day: Day) => void;
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS_OF_WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Layout constants (px) for responsive calculation
// Card: w-16 = 4rem = 64px, gap-1.5 = 0.375rem = 6px
const CARD_PX = 64;
const GAP_PX = 6;
const SLOT_PX = CARD_PX + GAP_PX;
// Nav buttons: size="icon" (36px) + gap-2 (8px) on each side. A phone has them beside the day's name instead.
const NAV_AREA_PX = 2 * (36 + 8);

export default function DateCarousel({ day, today, onSelect }: DateCarouselProps) {
    const containerRef = useRef<HTMLDivElement>(null);
    const [visibleDays, setVisibleDays] = useState(7);

    // Responsive: measure container and compute how many day cards fit
    useEffect(() => {
        const el = containerRef.current;
        if (!el) return;
        const update = (width: number) => {
            const available = width - (el.querySelector('button')?.offsetParent ? NAV_AREA_PX : 0);
            const max = Math.floor((available + GAP_PX) / SLOT_PX);
            const odd = max % 2 === 0 ? max - 1 : max;
            setVisibleDays(Math.max(3, Math.min(9, odd)));
        };
        const ro = new ResizeObserver(([entry]) => update(entry.contentRect.width));
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    const spread = Math.floor(visibleDays / 2);
    const days = useMemo(() => Array.from({ length: spread * 2 + 1 }, (_, index) => addDays(day, index - spread)), [day, spread]);

    // Compute month label positions
    const monthLabels = useMemo(() => {
        const groups: { month: number; year: number; startIdx: number; endIdx: number }[] = [];
        days.forEach((entry, index) => {
            const date = dayToDate(entry);
            const month = date.getUTCMonth();
            const year = date.getUTCFullYear();
            const last = groups[groups.length - 1];
            if (last && last.month === month && last.year === year) last.endIdx = index;
            else groups.push({ month, year, startIdx: index, endIdx: index });
        });

        if (groups.length === 1) {
            return [{ key: `${groups[0].year}-${groups[0].month}`, name: MONTH_NAMES[groups[0].month], position: spread }];
        }
        return groups.map((group, index) => ({
            key: `${group.year}-${group.month}`,
            name: MONTH_NAMES[group.month],
            position: index === 0 ? group.endIdx : group.startIdx,
        }));
    }, [days, spread]);

    return (
        <div ref={containerRef} className="flex items-center justify-center gap-2 p-3 w-full overflow-hidden">
            <Button variant="outline" size="icon" className="hidden shrink-0 md:inline-flex" aria-label="Previous day" onClick={() => onSelect(addDays(day, -1))}>
                <ChevronLeft className="h-4 w-4" />
            </Button>
            <div>
                {/* Month labels */}
                <div className="relative h-5 mb-0.5">
                    {monthLabels.map((label) => (
                        <span
                            key={label.key}
                            className="absolute top-0 text-xs font-medium text-muted-foreground -translate-x-1/2 whitespace-nowrap transition-[left] duration-200 ease-out"
                            style={{
                                left: `calc(${label.position} * (4rem + 0.375rem) + 2rem)`,
                            }}
                        >
                            {label.name}
                        </span>
                    ))}
                </div>
                {/* Date cards */}
                <div className="flex gap-1.5">
                    {days.map((entry) => {
                        const isSelected = entry === day;
                        const isToday = entry === today;
                        const date = dayToDate(entry);
                        return (
                            <div
                                key={entry}
                                role="button"
                                tabIndex={0}
                                aria-pressed={isSelected}
                                aria-label={formatDay(entry, { weekday: 'long', month: 'long', day: 'numeric' })}
                                data-day={entry}
                                className={`flex flex-col items-center justify-center w-16 h-20 rounded-lg cursor-pointer transition-all duration-200 ${
                                    isSelected ? 'bg-primary text-primary-foreground shadow-lg transform scale-105' : 'bg-background hover:bg-secondary'
                                }`}
                                onClick={() => onSelect(entry)}
                                onKeyDown={(event) => {
                                    if (event.key === 'Enter' || event.key === ' ') {
                                        event.preventDefault();
                                        onSelect(entry);
                                    }
                                }}
                            >
                                <div className={`text-xs ${isToday ? 'interBold' : ''}`}>{DAYS_OF_WEEK[date.getUTCDay()]}</div>
                                <div className={`text-xl ${isToday ? 'interBold' : ''}`}>{date.getUTCDate()}</div>
                            </div>
                        );
                    })}
                </div>
            </div>
            <Button variant="outline" size="icon" className="hidden shrink-0 md:inline-flex" aria-label="Next day" onClick={() => onSelect(addDays(day, 1))}>
                <ChevronRight className="h-4 w-4" />
            </Button>
        </div>
    );
}
