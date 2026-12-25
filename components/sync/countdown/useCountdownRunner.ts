'use client';

import { useCallback, useEffect, useState } from 'react';
import { useCheckingOff } from '@/components/sync/auth/CheckingOff';
import { useActingMember, useIsParent } from '@/components/sync/session';
import { useToast } from '@/components/ui/use-toast';
import { useCountdowns, type Countdowns } from '@/lib/data';
import { useFamilyDay } from '../useFamilyDay';

export type { CountdownRunnerActions, MemberRunner } from '@/lib/data';

function useNowMs(intervalMs: number): number {
    const [nowMs, setNowMs] = useState(() => Date.now());
    useEffect(() => {
        const interval = setInterval(() => setNowMs(Date.now()), intervalMs);
        return () => clearInterval(interval);
    }, [intervalMs]);
    return nowMs;
}

/** Everyone's countdown, for whoever is at this browser. */
export function useCountdownRunner(): Countdowns & { currentMemberId: string | null; canManageRoutines: boolean } {
    const person = useActingMember();
    const isParent = useIsParent();
    const { askWho } = useCheckingOff();
    const { toast } = useToast();
    const tell = useCallback(
        (title: string, description: string, isProblem = false) => void toast({ title, description, ...(isProblem && { variant: 'destructive' as const }) }),
        [toast]
    );
    const countdowns = useCountdowns({ familyDay: useFamilyDay(), nowMs: useNowMs(1000), person, isParent, askWho, tell });

    // Listening for `click` rather than `pointerdown` lets a button's own handler run first, so recording that someone
    // is there can never unmount the button being pressed.
    const { recordInteraction } = countdowns;
    useEffect(() => {
        window.addEventListener('click', recordInteraction);
        window.addEventListener('keydown', recordInteraction);
        return () => {
            window.removeEventListener('click', recordInteraction);
            window.removeEventListener('keydown', recordInteraction);
        };
    }, [recordInteraction]);

    return { ...countdowns, currentMemberId: person?.id ?? null, canManageRoutines: isParent };
}
