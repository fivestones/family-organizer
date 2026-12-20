'use client';

import { createContext, useContext, useMemo } from 'react';
import type { SessionManager, SessionSnapshot } from '@family-organizer/data/session/manager';
import { useFamilyMember, type FamilyMember, type Principal } from '@/lib/data';

// Who is signed in on this device, for every screen of the app on PowerSync. The frame provides it; a screen
// reads it. Everything below the frame is mounted afresh when the person changes, so what a screen reads here
// does not change under it. The frame reads the person's own record once, so a dialog opened later has it from its
// first render instead of starting a read of its own.

export interface Session {
    manager: SessionManager;
    principal: Principal;
    /** A parent who has stepped in on a device that rests on someone else. */
    steppedIn: boolean;
    snapshot: SessionSnapshot;
    /** The family member signed in, once the device has read them; `null` for the shared sign-in. */
    member: FamilyMember | null;
}

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ manager, snapshot, children }: { manager: SessionManager; snapshot: SessionSnapshot; children: React.ReactNode }) {
    const principal = snapshot.device!.principal;
    const { data: member, isLoading, error } = useFamilyMember(principal.familyMemberId);
    const value = useMemo(() => ({ manager, principal, steppedIn: snapshot.steppedIn, snapshot, member }), [manager, member, principal, snapshot]);
    if (principal.familyMemberId && (isLoading || member?.id !== principal.familyMemberId || (member.role === 'parent') !== (principal.type === 'parent'))) {
        return <div className="grid min-h-64 place-items-center gap-3 p-6" role="status">
            {isLoading ? 'Loading your profile…' : <><p>{error?.message || 'This profile is unavailable.'}</p><button className="underline" onClick={() => void manager.signOut()}>Sign out</button></>}
        </div>;
    }
    return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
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
