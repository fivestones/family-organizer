'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SharedScheduleSettings } from '@family-organizer/shared-core';
import { familyDay, useSetting, type Day } from '@/lib/data';

export interface FamilyDayState {
    /** The family's today. */
    today: Day;
    schedule: SharedScheduleSettings;
    /** The zone a parent confirmed, or `null` when the family's days follow each device's own clock. */
    timeZone: string | null;
    /** True until the household's settings have been read; `today` is the device's guess until then. */
    isLoading: boolean;
    error: Error | undefined;
}

const CHECK_EVERY_MS = 30_000;

/**
 * Live. The family's today, by the household's day boundary and time zone. It moves on when the boundary passes, and
 * when the page comes back to the front after the device has slept, and at no other time, so a screen that reads it
 * redraws once a day.
 */
export function useFamilyDay(): FamilyDayState {
    const scheduleSetting = useSetting('householdSchedule');
    const zoneSetting = useSetting('householdTimeZone');
    const schedule = scheduleSetting.data;
    const timeZone = zoneSetting.data;
    const [today, setToday] = useState<Day>(() => familyDay(new Date(), schedule, timeZone));

    useEffect(() => {
        const check = () => setToday(familyDay(new Date(), schedule, timeZone));
        check();
        const timer = window.setInterval(check, CHECK_EVERY_MS);
        const onVisible = () => {
            if (document.visibilityState === 'visible') check();
        };
        document.addEventListener('visibilitychange', onVisible);
        window.addEventListener('focus', check);
        window.addEventListener('pageshow', check);
        return () => {
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', onVisible);
            window.removeEventListener('focus', check);
            window.removeEventListener('pageshow', check);
        };
    }, [schedule, timeZone]);

    return {
        today,
        schedule,
        timeZone,
        isLoading: scheduleSetting.isLoading || zoneSetting.isLoading,
        error: scheduleSetting.error || zoneSetting.error,
    };
}

/**
 * The day a screen shows: today until someone picks another day, and then theirs. When the family's day moves on, a
 * screen that was showing today moves with it; one showing a day someone chose stays on it.
 */
export function useShownDay(today: Day, initial?: Day | null): [Day, (day: Day) => void] {
    const [chosen, setChosen] = useState<Day | null>(() => (initial && initial !== today ? initial : null));
    if (chosen !== null && chosen === today) {
        // The chosen day has come round: from here the screen follows today again.
        setChosen(null);
    }
    const choose = useCallback((day: Day) => setChosen(day === today ? null : day), [today]);
    return [chosen ?? today, choose];
}
