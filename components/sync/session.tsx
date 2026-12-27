'use client';

import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { SessionManager, SessionSnapshot } from '@family-organizer/data/session/manager';
import { Waiting } from './Waiting';
import { useFamilyMember, useFamilyMembers, useNepaliYears, type FamilyMember, type Principal } from '@/lib/data';

// Who is signed in on this device, for every screen of the app on PowerSync. The frame provides it; a screen
// reads it. Everything below the frame is mounted afresh when the person changes, so what a screen reads here
// does not change under it. The frame reads the person's own record once, so a dialog opened later has it from its
// first render instead of starting a read of its own.
//
// With nobody signed in, someone may be picked to check off chores. That can change at any time, and nothing is
// mounted afresh for it.

export interface Session {
    manager: SessionManager;
    principal: Principal;
    /** Someone who has logged in on a device that rests on someone else. */
    steppedIn: boolean;
    snapshot: SessionSnapshot;
    /** The family member signed in, once the device has read them; `null` for the shared sign-in. */
    member: FamilyMember | null;
    /** With nobody signed in, who is picked to check off chores. */
    marker: FamilyMember | null;
    /** Everyone in the family, in its own order. Whoever can be picked comes from here, so that they are found here. */
    family: readonly FamilyMember[];
}

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ manager, snapshot, children }: { manager: SessionManager; snapshot: SessionSnapshot; children: React.ReactNode }) {
    const principal = snapshot.device!.principal;
    const { data: member, isLoading, error } = useFamilyMember(principal.familyMemberId);
    const { data: family, isLoading: isLoadingFamily } = useFamilyMembers();
    const knowsNepaliYears = useNepaliYears();
    // Looked up among people already here, so that a pick is on the screen at once.
    const marker = useMemo(() => family.find((each) => each.id === snapshot.marker) ?? null, [family, snapshot.marker]);
    const value = useMemo(() => ({ manager, principal, steppedIn: snapshot.steppedIn, snapshot, member, marker, family }), [family, manager, marker, member, principal, snapshot]);
    if (principal.familyMemberId && (isLoading || member?.id !== principal.familyMemberId || (member.role === 'parent') !== (principal.type === 'parent'))) {
        return <NoProfile problem={isLoading ? undefined : error?.message} onSignOut={() => void manager.signOut()} />;
    }
    // Someone picked before the page was loaded: what it asks, it asks them, so it waits to know who they are.
    if (snapshot.marker && !marker && isLoadingFamily) return <Waiting>Loading…</Waiting>;
    // Every date is right from the first one drawn.
    if (!knowsNepaliYears) return <Waiting>Loading…</Waiting>;
    return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

/** How long someone's own record may take to come. A login's first moments can say that everything is here before it is. */
const PROFILE_WAIT_MS = 8000;

/** In place of the app until the person's own record is here, or once it seems that it will not be. */
function NoProfile({ problem, onSignOut }: { problem: string | undefined; onSignOut: () => void }) {
    const [isLate, setIsLate] = useState(false);
    useEffect(() => {
        const timer = setTimeout(() => setIsLate(true), PROFILE_WAIT_MS);
        return () => clearTimeout(timer);
    }, []);
    if (!problem && !isLate) return <Waiting>Loading your profile…</Waiting>;
    return (
        <div className="grid min-h-64 place-items-center gap-3 p-6" role="status">
            <p>{problem || 'This profile is unavailable.'}</p>
            <button className="underline" onClick={onSignOut}>
                Log out
            </button>
        </div>
    );
}

export function useSession(): Session {
    const session = useContext(SessionContext);
    if (!session) throw new Error('useSession is for screens inside the app on PowerSync.');
    return session;
}

/** Whether a parent is signed in. Most of what only a parent may do is refused by the rules as well; this decides what is shown. */
export const useIsParent = (): boolean => useSession().principal.type === 'parent';

/** The family member who is signed in, or `null` for the shared sign-in, which is nobody in particular. */
export function useCurrentMember(): FamilyMember | null {
    return useSession().member;
}

/** Whoever a chore checked off now is recorded as checked off by: the person signed in, or the one picked. */
export function useActingMember(): FamilyMember | null {
    const { member, marker } = useSession();
    return member ?? marker;
}
