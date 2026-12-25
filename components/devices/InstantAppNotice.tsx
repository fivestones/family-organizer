'use client';

import { useMemo, useRef } from 'react';
import { CLIENT_BUILD } from '@family-organizer/data/session/check-in';
import { InstallationWatch } from '@family-organizer/data/session/watch';
import { useAuth } from '@/components/AuthProvider';
import { useInstantPrincipal } from '@/components/InstantFamilySessionProvider';
import { sendReport } from '@/lib/check-in-client';
import { useFamilyMembers } from '@/lib/data';
import { deviceJournal, setJournalPerson } from '@/lib/device-journal';
import { AppNotice } from './AppNotice';
import { LeftoverChanges } from './LeftoverChanges';

/** What the app on InstantDB says of itself, and what it does about what the server says. */
export function InstantAppNotice() {
    const { currentUser } = useAuth();
    const { signOutPrincipal } = useInstantPrincipal();
    const { data: members } = useFamilyMembers();
    const person = useRef<string | null>(null);
    person.current = currentUser?.id ?? null;
    setJournalPerson(person.current);

    const watch = useMemo(
        () =>
            new InstallationWatch({
                running: { build: CLIENT_BUILD, backend: 'instant', dataGeneration: null },
                report: async () => {
                    await deviceJournal.reconcile();
                    const lines = deviceJournal.lines();
                    return { familyMemberId: person.current, unsentCount: lines.length, oldestUnsentAt: lines[0]?.at ?? null };
                },
                send: (report) => sendReport(report),
            }),
        []
    );

    return (
        <>
            {/* A device that is shut out keeps no login to InstantDB, which does not know the household's devices. */}
            <AppNotice watch={watch} onRemoved={() => void signOutPrincipal()} />
            <LeftoverChanges onInstant nameOf={(id) => members.find((member) => member.id === id)?.name} className="mx-auto my-3 w-[calc(100%-2rem)] max-w-3xl shrink-0" />
        </>
    );
}
