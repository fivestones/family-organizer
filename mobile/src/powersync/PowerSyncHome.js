import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, AppState, Pressable, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { bindDevice } from '../../../packages/data/src/powersync';
import { SessionManager } from '../../../packages/data/src/session/manager';
import { principalKey } from '../lib/data';
import { getServerUrl } from '../lib/server-url';
import { useDeviceSession } from '../providers/DeviceSessionProvider';
import { useNetworkStatus } from '../providers/NetworkStatusProvider';
import { useAppTheme } from '../theme/ThemeProvider';
import { nativePlatform } from './platform';
import { ChoreDay } from './ChoreDay';

function Loading({ message, onRetry }) {
  const { colors } = useAppTheme();
  const { clearDeviceSession } = useDeviceSession();
  return (
    <View style={{ flex: 1, padding: 32, gap: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
      {!onRetry && <ActivityIndicator color={colors.accentDashboard} />}
      <Text style={{ color: colors.ink, textAlign: 'center' }}>{message}</Text>
      {onRetry && <>
        <Pressable accessibilityRole="button" onPress={onRetry} style={{ padding: 12 }}>
          <Text style={{ color: colors.ink, fontWeight: '700' }}>Try again</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => clearDeviceSession()} style={{ padding: 12 }}>
          <Text style={{ color: colors.inkMuted }}>Return to activation</Text>
        </Pressable>
      </>}
    </View>
  );
}

// Wait for the previous owner of the SQLite handles to close them before opening them again.
let closing = Promise.resolve();

export function PowerSyncHome({ config }) {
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

  if (failed) return <Loading message="Could not open the family data on this device." onRetry={() => { setFailed(false); retry(n => n + 1); }} />;
  if (!manager) return <Loading message="Opening your family organizer…" />;
  return <Session manager={manager} frozen={config.writesFrozen} />;
}

function Session({ manager, frozen }) {
  const { isOnline } = useNetworkStatus();
  const snapshot = useSyncExternalStore(manager.subscribe, manager.getSnapshot);
  const { device, ends, marker } = snapshot;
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

  // As on the web, remount every live read when the active database changes.
  const key = useMemo(() => {
    if (!device) return null;
    bindDevice(device);
    return principalKey(device.principal);
  }, [device]);

  if (!device) return <Loading message={error || 'Loading the household…'} onRetry={error ? () => retry(n => n + 1) : undefined} />;
  return (
    <View style={{ flex: 1 }} onStartShouldSetResponderCapture={recordTouch}>
      <StatusBar style="light" />
      <ChoreDay key={marker || key} manager={manager} snapshot={snapshot} frozen={frozen} />
    </View>
  );
}
