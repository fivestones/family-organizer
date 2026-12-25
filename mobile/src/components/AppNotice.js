import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, AppState, Keyboard, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { StatusBar } from 'expo-status-bar';
import { leftOver } from '../../../packages/data/src/session/journal';
import { mayRestartFor } from '../lib/check-in';
import { momentName } from '../lib/data';
import { deviceJournal } from '../lib/device-journal';
import { useDeviceSession } from '../providers/DeviceSessionProvider';
import { useNetworkStatus } from '../providers/NetworkStatusProvider';
import { useAppTheme } from '../theme/ThemeProvider';
import { radii, shadows, spacing, withAlpha } from '../theme/tokens';

// What the phone does about what the server says of itself, as components/devices/ does on the web: a bar over the app
// while changes are paused, a fresh start when the family has moved, and word of any change that never got there. The
// frame of the app on either backend puts it around its screens.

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
    if (!watch) return undefined;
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

const nothingYet = { verdict: 'carry-on', reason: '' };
const never = () => () => undefined;

/** Whether changes are paused. Until the server has been asked, it is what it said when it was last heard from. */
export function useChangesPaused(watch, lastHeard) {
  const { verdict, reason } = useSyncExternalStore(watch.subscribe, watch.getState);
  return reason ? verdict === 'frozen' : Boolean(lastHeard);
}

function useLeftOver(onInstant) {
  const [lines, setLines] = useState([]);
  useEffect(() => {
    const read = () => setLines(leftOver(deviceJournal.lines(), onInstant));
    read();
    return deviceJournal.subscribe(read);
  }, [onInstant]);
  return lines;
}

/**
 * `watch` is the app's own InstallationWatch, or `null` before there is one. `onRestart` starts the app again on what
 * the server now says. `nameOf` gives a person's name from their id.
 */
export function AppNotice({ watch, onInstant, nameOf, onRestart, children }) {
  const { validateDeviceSession } = useDeviceSession();
  const { colors } = useAppTheme();
  const { top } = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { verdict, reason } = useSyncExternalStore(watch?.subscribe ?? never, watch?.getState ?? (() => nothingYet));
  const [restarting, setRestarting] = useState(false);
  const [showing, setShowing] = useState(false);
  const lines = useLeftOver(onInstant);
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
  const one = lines.length === 1;
  return (
    <View style={styles.app}>
      {bar || lines.length ? (
        <View style={[styles.bars, { paddingTop: top + spacing.xs }]}>
          <StatusBar style="light" />
          {bar ? (
            <View style={styles.bar} testID="app-notice" accessibilityRole="alert">
              <Ionicons name={bar.icon} size={20} color={colors.warning} />
              <Text style={styles.text}>{bar.text}</Text>
              {verdict === 'restart' ? (
                <Pressable accessibilityRole="button" accessibilityState={{ busy: restarting }} disabled={restarting} onPress={restart} hitSlop={8} style={styles.button}>
                  {restarting ? <ActivityIndicator size="small" color={colors.canvasText} /> : <Text style={styles.buttonText}>Reload</Text>}
                </Pressable>
              ) : null}
            </View>
          ) : null}
          {lines.length ? (
            <View style={styles.bar} testID="leftover-changes">
              <Ionicons name="warning" size={20} color={colors.warning} />
              <Text style={styles.text}>
                {one ? 'A change' : `${lines.length} changes`} made on this device may not have been saved.
              </Text>
              <Pressable accessibilityRole="button" onPress={() => setShowing(true)} hitSlop={8} style={styles.button}>
                <Text style={styles.buttonText}>Show</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}
      {/* Measured afresh, so that what is under a bar does not leave room for the status bar a second time. */}
      <SafeAreaProvider>{children}</SafeAreaProvider>
      <Modal visible={showing && lines.length > 0} transparent animationType="fade" onRequestClose={() => setShowing(false)}>
        <Pressable style={styles.overlay} onPress={() => setShowing(false)}>
          <Pressable style={styles.sheet} onPress={() => undefined}>
            <Text style={styles.heading}>Changes to check</Text>
            <Text style={styles.why}>
              {one ? 'This was' : 'These were'} made on this device, and the family may not have {one ? 'it' : 'them'}. Make {one ? 'it' : 'them'} again if {one ? 'it is' : 'they are'} missing.
            </Text>
            <ScrollView style={styles.lines}>
              {lines.map((line) => (
                <View key={line.id} style={styles.line}>
                  <Text style={styles.what}>{line.what}</Text>
                  <Text style={styles.when}>{[line.by ? nameOf(line.by) : null, momentName(line.at, 'full')].filter(Boolean).join(' · ')}</Text>
                </View>
              ))}
            </ScrollView>
            <Pressable
              accessibilityRole="button"
              style={styles.done}
              onPress={() => {
                setShowing(false);
                lines.forEach(({ id }) => deviceJournal.cross(id));
              }}
            >
              <Text style={styles.doneText}>Got it</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
    app: { flex: 1, backgroundColor: colors.bg },
    bars: { backgroundColor: colors.canvasStrong, paddingHorizontal: spacing.lg, paddingBottom: spacing.sm, gap: spacing.sm },
    bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 32 },
    text: { flex: 1, color: colors.canvasText, fontSize: 13, lineHeight: 18, fontWeight: '600' },
    button: {
      minWidth: 68,
      minHeight: 32,
      paddingHorizontal: spacing.md,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.canvasLine,
      backgroundColor: withAlpha(colors.canvasText, 0.1),
    },
    buttonText: { color: colors.canvasText, fontSize: 13, fontWeight: '800' },
    overlay: { flex: 1, justifyContent: 'center', padding: spacing.lg, backgroundColor: withAlpha(colors.canvasStrong, 0.48) },
    sheet: { maxHeight: '80%', width: '100%', maxWidth: 480, alignSelf: 'center', backgroundColor: colors.panel, borderRadius: 20, padding: spacing.lg, gap: spacing.sm, ...shadows.float },
    heading: { color: colors.ink, fontSize: 18, fontWeight: '800' },
    why: { color: colors.inkMuted, fontSize: 14, lineHeight: 20 },
    lines: { flexGrow: 0, flexShrink: 1 },
    line: { paddingVertical: spacing.sm, gap: 2, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
    what: { color: colors.ink, fontSize: 15, fontWeight: '700' },
    when: { color: colors.inkMuted, fontSize: 13 },
    done: { alignItems: 'center', paddingVertical: 12, borderRadius: radii.md, backgroundColor: colors.accentDashboard },
    doneText: { color: colors.onAccent, fontSize: 15, fontWeight: '800' },
  });
