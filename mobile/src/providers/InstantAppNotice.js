import React, { useEffect, useMemo, useRef } from 'react';
import { CLIENT_BUILD } from '../../../packages/data/src/session/check-in';
import { InstallationWatch } from '../../../packages/data/src/session/watch';
import { AppNotice } from '../components/AppNotice';
import { sendReport } from '../lib/check-in';
import { deviceJournal, setJournalPerson } from '../lib/device-journal';
import { useDeviceSession } from './DeviceSessionProvider';
import { useFamilyAuth } from './FamilyAuthProvider';
import { useInstantPrincipal } from './InstantPrincipalProvider';

/** What the app on InstantDB says of itself, and what it does about what the server says. */
export function InstantAppNotice({ onRestart, children }) {
  const { activationIssue, activationRequired, readDeviceToken } = useDeviceSession();
  const { clearFamilySessionState, currentUser, familyMembers } = useFamilyAuth();
  const { clearPrincipalState } = useInstantPrincipal();
  const person = useRef(null);
  person.current = currentUser?.id ?? null;
  setJournalPerson(person.current);

  const watch = useMemo(() => (activationRequired ? null : new InstallationWatch({
    running: { build: CLIENT_BUILD, backend: 'instant', dataGeneration: null },
    report: async () => {
      await deviceJournal.reconcile();
      const lines = deviceJournal.lines();
      return { familyMemberId: person.current, unsentCount: lines.length, oldestUnsentAt: lines[0]?.at ?? null };
    },
    send: (report) => sendReport(report, readDeviceToken),
  })), [activationRequired, readDeviceToken]);

  // A device that was removed keeps no login to InstantDB, which does not know the household's devices.
  const forget = useRef(null);
  forget.current = async () => {
    await clearFamilySessionState();
    await clearPrincipalState();
  };
  const isRemoved = activationIssue?.code === 'removed';
  useEffect(() => {
    if (isRemoved) void forget.current();
  }, [isRemoved]);

  return (
    <AppNotice watch={watch} onInstant onRestart={onRestart} nameOf={(id) => familyMembers.find((member) => member.id === id)?.name}>
      {children}
    </AppNotice>
  );
}
