'use client';

import React, { useState } from 'react';
import { lastDayOff, useTimeOff, type FamilyMember, type TimeOff } from '@/lib/data';
import { useFamilyDay } from '../useFamilyDay';
import { TimeOffDialog } from './TimeOff';
import { awaySentence } from './time-off-text';

interface AwayNoteProps {
    /** The job, once it has been added. */
    choreId?: string;
    assigneeIds: readonly string[];
    /** They take turns at it. */
    rotates: boolean;
    familyMembers: readonly FamilyMember[];
}

/**
 * What a job's form says about anyone on it who is away again and again: when, and who does the job then. A job added
 * later goes by the time off itself.
 */
export default function AwayNote({ choreId, assigneeIds, rotates, familyMembers }: AwayNoteProps) {
    const { today } = useFamilyDay();
    const { data } = useTimeOff();
    const [changing, setChanging] = useState<string | null>(null);
    const nameOf = (id: string) => familyMembers.find((member) => member.id === id)?.name || 'Someone';
    const away = data.filter(
        (entry) =>
            entry.repeatWeeks !== null &&
            assigneeIds.includes(entry.memberId) &&
            (lastDayOff(entry) ?? today) >= today &&
            (entry.everyChore || entry.jobs.some((job) => job.choreId === choreId))
    );

    const whoCovers = ({ memberId, jobs, coverBy }: TimeOff) => {
        // Each does their own.
        if (assigneeIds.length > 1 && !rotates) return `${nameOf(memberId)} skips this then.`;
        const own = jobs.find((job) => job.choreId === choreId)?.cover;
        if (own?.kind === 'person' && own.memberId) return `${nameOf(own.memberId)} covers this then.`;
        if (own?.kind === 'none') return 'Nobody covers this then.';
        if (rotates) return 'The next person takes those turns.';
        return coverBy ? `${nameOf(coverBy)} covers this then.` : 'Nobody covers this then.';
    };

    return (
        <>
            {away.map((entry) => (
                <p key={entry.id} className="rounded-md bg-muted px-3 py-2 text-xs">
                    {awaySentence(nameOf(entry.memberId), entry)} {whoCovers(entry)}{' '}
                    <button type="button" className="font-medium underline underline-offset-2 hover:no-underline" onClick={() => setChanging(entry.id)}>
                        Change
                    </button>
                </p>
            ))}
            <TimeOffDialog key={changing ?? ''} timeOffId={changing ?? undefined} open={changing !== null} onOpenChange={(open) => !open && setChanging(null)} />
        </>
    );
}
