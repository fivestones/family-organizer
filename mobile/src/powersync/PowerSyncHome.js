import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { bindDevice } from '../../../packages/data/src/powersync';
import { SessionManager } from '../../../packages/data/src/session/manager';
import { principalKey } from '../lib/data';
import { getServerUrl } from '../lib/server-url';
import { useDeviceSession } from '../providers/DeviceSessionProvider';
import { useNetworkStatus } from '../providers/NetworkStatusProvider';
import { CheckingOffProvider } from './CheckingOff';
import { Loading } from './Loading';
import { nativePlatform } from './platform';
import { SessionProvider } from './session';

/** Stopped, with a way to try again and a way back to choosing a server. */
function CouldNotOpen({ message, onRetry }) {
  const { clearDeviceSession } = useDeviceSession();
  return <Loading message={message} stopped actions={[{ label: 'Try again', onPress: onRetry }, { label: 'Return to activation', onPress: () => clearDeviceSession() }]} />;
}

// Wait for the previous owner of the SQLite handles to close them before opening them again.
let closing = Promise.resolve();

/** The app on PowerSync around its screens: it opens the family's data on this device and says who is using it. */
export function PowerSyncHome({ config, children }) {
  const { readDeviceToken } = useDeviceSession();
  const [manager, setManager] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);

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
  return <Session manager={manager} frozen={config.writesFrozen}>{children}</Session>;
}

function Session({ manager, frozen, children }) {
  const { isOnline } = useNetworkStatus();
  const snapshot = useSyncExternalStore(manager.subscribe, manager.getSnapshot);
  const { device, ends } = snapshot;
  const [error, setError] = useState('');
  const [attempt, retry] = useState(0);
  const lastTouch = useRef(0);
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
        <CheckingOffProvider>{children}</CheckingOffProvider>
      </SessionProvider>
    </View>
  );
}
