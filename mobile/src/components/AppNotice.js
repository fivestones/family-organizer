import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, Keyboard } from 'react-native';
import { mayRestartFor } from '../lib/check-in';
import { useDeviceSession } from '../providers/DeviceSessionProvider';
import { useNetworkStatus } from '../providers/NetworkStatusProvider';
import { NoticeBar, UnderBars } from './NoticeBar';

// What the phone does about what the server says of itself, as components/devices/ does on the web: a bar over the app
// while changes are paused, and a fresh start when the family's data has been replaced.

const CHECK_EVERY_MS = 60_000;

const BARS = {
  frozen: { icon: 'pause-circle', text: 'Changes are paused while Family Organizer is being moved. You can look at everything, and it will be back shortly.' },
  restart: { icon: 'refresh', text: 'Family Organizer has moved.' },
  update: { icon: 'arrow-up-circle', text: 'There is a new version of Family Organizer. Ask a parent to put it on this device.' },
};

/** Checks in as the app starts, when it comes back to the front or finds a network, and every minute in between. */
function useCheckIns(watch) {
  const { isOnline } = useNetworkStatus();
  useEffect(() => {
    // Asked with no network too: a server in the house answers without the internet, and no answer changes nothing.
    const ifSeen = () => {
      if (AppState.currentState === 'active') void watch.check();
    };
    void watch.check();
    const timer = setInterval(ifSeen, CHECK_EVERY_MS);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void watch.check();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [isOnline, watch]);
}

/** Whether changes are paused. Until the server has been asked, it is what it said when it was last heard from. */
export function useChangesPaused(watch, lastHeard) {
  const { verdict, reason } = useSyncExternalStore(watch.subscribe, watch.getState);
  return reason ? verdict === 'frozen' : Boolean(lastHeard);
}

/** `watch` is the app's own InstallationWatch. `onRestart` starts the app again on what the server now says. */
export function AppNotice({ watch, onRestart, children }) {
  const { validateDeviceSession } = useDeviceSession();
  const { verdict, reason } = useSyncExternalStore(watch.subscribe, watch.getState);
  const [restarting, setRestarting] = useState(false);
  useCheckIns(watch);

  // Refreshing its token settles whether this device is still let in, and says why on the activation page if it is not.
  useEffect(() => {
    if (verdict === 'removed' || verdict === 'shut-out') void validateDeviceSession();
  }, [validateDeviceSession, verdict]);

  const startAgain = useRef(onRestart);
  startAgain.current = onRestart;
  const restart = useCallback(async () => {
    setRestarting(true);
    try {
      await startAgain.current();
    } catch {
      // The server went away again. The bar stays, with its button.
    } finally {
      setRestarting(false);
    }
  }, []);
  useEffect(() => {
    if (verdict !== 'restart') return undefined;
    const attempt = () => {
      // Nobody has their typing taken away.
      if (!Keyboard.isVisible() && mayRestartFor(`${verdict}:${reason}`)) void restart();
    };
    attempt();
    const timer = setInterval(attempt, 5_000);
    return () => clearInterval(timer);
  }, [reason, restart, verdict]);

  const bar = BARS[verdict];
  return (
    <UnderBars
      bars={bar ? <NoticeBar testID="app-notice" icon={bar.icon} text={bar.text} button={verdict === 'restart' ? { label: 'Reload', onPress: restart, isBusy: restarting } : null} /> : null}
    >
      {children}
    </UnderBars>
  );
}
