import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useFamilyMembers, useNepaliYears } from '../lib/data';
import { Loading } from './Loading';

// Who is on this device, for every screen of the app on PowerSync, as components/sync/session.tsx is on the web. The
// frame provides it and mounts everything below it afresh when someone logs in or out, so a login does not change under
// a screen. With nobody logged in, someone may be picked to check off chores. That can change at any time, and nothing
// is mounted afresh for it.

const SessionContext = createContext(null);

/**
 * - `principal`: whose database this is. With nobody logged in it is the family's shared one.
 * - `member`: the person logged in, or `null`.
 * - `marker`: with nobody logged in, whoever is picked to check off chores, or `null`.
 * - `family`: everyone, in the family's own order.
 * - `frozen`: the family's server is taking no changes.
 */
export function SessionProvider({ manager, snapshot, frozen, children }) {
  const { principal } = snapshot.device;
  const { data: family, isLoading, error } = useFamilyMembers();
  const knowsNepaliYears = useNepaliYears();
  const value = useMemo(() => {
    const find = id => family.find(person => person.id === id) ?? null;
    return { manager, snapshot, principal, frozen, family, member: find(principal.familyMemberId), marker: find(snapshot.marker) };
  }, [family, frozen, manager, principal, snapshot]);

  // Their own record says what they may see, so a login waits for it. It has to agree with what they logged in as.
  const { member } = value;
  if (principal.familyMemberId && (!member || (member.role === 'parent') !== (principal.type === 'parent'))) {
    return <NoProfile problem={isLoading ? null : error?.message} onLogOut={() => manager.signOut()} />;
  }
  // Every date is right from the first one drawn.
  if (!knowsNepaliYears) return <Loading message="Loading the household…" />;
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

/** How long someone's own record may take to come. A login's first moments can say that everything is here before it is. */
const PROFILE_WAIT_MS = 8000;

/** In place of the app until the person's own record is here, or once it seems that it will not be. */
function NoProfile({ problem, onLogOut }) {
  const [isLate, setIsLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setIsLate(true), PROFILE_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);
  const stopped = Boolean(problem) || isLate;
  return <Loading message={stopped ? problem || 'This profile is unavailable.' : 'Loading your profile…'} stopped={stopped} actions={[{ label: 'Log out', onPress: onLogOut }]} />;
}

export function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession is for screens inside the app on PowerSync.');
  return session;
}
