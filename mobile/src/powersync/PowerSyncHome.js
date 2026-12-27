import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { bindDevice } from '../../../packages/data/src/powersync';
import { CLIENT_BUILD } from '../../../packages/data/src/session/check-in';
import { SessionManager } from '../../../packages/data/src/session/manager';
import { SESSION_TOKEN_HEADER } from '../../../packages/data/src/session/platform';
import { InstallationWatch } from '../../../packages/data/src/session/watch';
import { AppNotice, useChangesPaused } from '../components/AppNotice';
import { sendReport } from '../lib/check-in';
import { principalKey } from '../lib/data';
import { getServerUrl } from '../lib/server-url';
import { useDeviceSession } from '../providers/DeviceSessionProvider';
import { useNetworkStatus } from '../providers/NetworkStatusProvider';
import { CheckingOffProvider } from './CheckingOff';
import { Guard, outliveErrors } from './Guard';
import { Loading } from './Loading';
import { MessageNotices } from './messages/MessageNotices';
import { OutboxProvider } from './messages/outbox';
import { WithdrawalsNotice } from './finance/Withdrawals';
import { NepaliDatesNotice } from './NepaliDates';
import { nativePlatform } from './platform';
import { SessionProvider, useSession } from './session';
import { StayPut } from './StayPut';

/** Stopped, with a way to try again and a way back to choosing a server. */
function CouldNotOpen({ message, onRetry }) {
  const { clearDeviceSession } = useDeviceSession();
  return <Loading message={message} stopped actions={[{ label: 'Try again', onPress: onRetry }, { label: 'Return to activation', onPress: () => clearDeviceSession() }]} />;
}

/** Tells the server what this phone has not sent, for whoever is logged in, and hears what it says of itself. */
function watchFor(manager, config, readDeviceToken) {
  // A queued change carries no time of its own. This is when the app first saw that there were any.
  let unsentSince = null;
  return new InstallationWatch({
    running: { build: CLIENT_BUILD, backend: 'powersync', dataGeneration: config.dataGeneration },
    report: async () => {
      const unsentCount = await manager.countUnsent();
      unsentSince = unsentCount === 0 ? null : unsentSince ?? new Date().toISOString();
      return { familyMemberId: manager.getSnapshot().device?.principal.familyMemberId ?? null, unsentCount, oldestUnsentAt: unsentSince };
    },
    send: (report) => {
      const token = manager.getSnapshot().device?.sessionToken;
      return sendReport(report, readDeviceToken, token ? { [SESSION_TOKEN_HEADER]: token } : {});
    },
  });
}

// Wait for the previous owner of the SQLite handles to close them before opening them again.
let closing = Promise.resolve();

/** The app on PowerSync around its screens: it opens the family's data on this device and says who is using it. */
export function PowerSyncHome({ config, onRestart, children }) {
  const { readDeviceToken } = useDeviceSession();
  const [manager, setManager] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);

  useEffect(outliveErrors, []);

  useEffect(() => {
    let stopped = false;
    const opening = closing.then(async () => {
      if (stopped) return;
      const session = await SessionManager.start(await nativePlatform(getServerUrl(), readDeviceToken), config);
      const { ends, device } = session.getSnapshot();
      if (ends && Date.now() >= ends.since + ends.idleMs) {
        if (device?.principal.familyMemberId) await session.signOut();
        else session.pick(null);
      }
      if (!stopped) setManager(session);
      return session;
    });
    opening.catch(() => { if (!stopped) setFailed(true); });
    return () => {
      stopped = true;
      closing = opening.then(session => session?.stop()).catch(() => {});
    };
  }, [config, attempt, readDeviceToken]);

  if (failed) return <CouldNotOpen message="Could not open the family data on this device." onRetry={() => { setFailed(false); retry(n => n + 1); }} />;
  if (!manager) return <Loading message="Opening your family organizer…" />;
  return (
    <Guard name="app">
      <Session manager={manager} config={config} onRestart={onRestart}>{children}</Session>
    </Guard>
  );
}

/** Keeps everyone's name where the frame can find it, which is outside what knows the family. */
function Names({ into }) {
  const { family } = useSession();
  into.current = new Map(family.map(({ id, name }) => [id, name]));
  return null;
}

function Session({ manager, config, onRestart, children }) {
  const { readDeviceToken } = useDeviceSession();
  const watch = useMemo(() => watchFor(manager, config, readDeviceToken), [config, manager, readDeviceToken]);
  const frozen = useChangesPaused(watch, config.writesFrozen);
  const names = useRef(new Map());
  return (
    <AppNotice watch={watch} onInstant={false} onRestart={onRestart} nameOf={(id) => names.current.get(id)}>
      <SignedIn manager={manager} frozen={frozen} names={names}>{children}</SignedIn>
    </AppNotice>
  );
}

function SignedIn({ manager, frozen, names, children }) {
  const { isOnline } = useNetworkStatus();
  const snapshot = useSyncExternalStore(manager.subscribe, manager.getSnapshot);
  const { device, ends } = snapshot;
  const [error, setError] = useState('');
  const [attempt, retry] = useState(0);
  const lastTouch = useRef(0);
  const place = useRef(null);
  const checkIdle = useCallback(() => {
    if (!ends || Date.now() < Math.max(ends.since, lastTouch.current) + ends.idleMs) return false;
    if (device?.principal.familyMemberId) void manager.signOut();
    else manager.pick(null);
    return true;
  }, [device, ends, manager]);
  const recordTouch = useCallback(() => {
    if (checkIdle()) return true;
    lastTouch.current = Date.now();
    return false;
  }, [checkIdle]);

  useEffect(() => {
    if (device) return;
    let active = true;
    setError('');
    manager.signIn().catch(() => {
      if (active) setError('Connect to the family server to load the household.');
    });
    return () => { active = false; };
  }, [device, manager, attempt, isOnline]);

  useEffect(() => {
    if (isOnline) void manager.reconnected();
  }, [isOnline, manager]);

  useEffect(() => {
    const timer = ends ? setInterval(checkIdle, 1000) : null;
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') return;
      checkIdle();
      void manager.reconnected();
      if (!device) retry(n => n + 1);
    });
    return () => {
      if (timer) clearInterval(timer);
      subscription.remove();
    };
  }, [device, manager, ends, checkIdle]);

  // As on the web, remount every live read when the active database changes. Picking a name does not change it, so the
  // day and the person on the screen stay.
  const key = useMemo(() => {
    if (!device) return null;
    bindDevice(device);
    return principalKey(device.principal);
  }, [device]);

  if (!device) return error ? <CouldNotOpen message={error} onRetry={() => retry(n => n + 1)} /> : <Loading message="Loading the household…" />;
  return (
    <View style={{ flex: 1 }} onStartShouldSetResponderCapture={recordTouch}>
      <StatusBar style="light" />
      <SessionProvider key={key} manager={manager} snapshot={snapshot} frozen={frozen}>
        <Names into={names} />
        <MessageNotices />
        <NepaliDatesNotice>
          <WithdrawalsNotice>
            <OutboxProvider>
              <StayPut place={place} stays={Boolean(device.principal.familyMemberId)}>
                <CheckingOffProvider>{children}</CheckingOffProvider>
              </StayPut>
            </OutboxProvider>
          </WithdrawalsNotice>
        </NepaliDatesNotice>
      </SessionProvider>
    </View>
  );
}
