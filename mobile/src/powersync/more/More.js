import React from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSyncState } from '../../../../packages/data/src/powersync/status';
import { ScreenScaffold } from '../../components/ScreenScaffold';
import { revokeMobileDeviceSession } from '../../lib/api-client';
import { getServerUrl } from '../../lib/server-url';
import { useDeviceSession } from '../../providers/DeviceSessionProvider';
import { useNetworkStatus } from '../../providers/NetworkStatusProvider';
import { radii, spacing, withAlpha } from '../../theme/tokens';
import { useCheckingOff } from '../CheckingOff';
import { confirm } from '../checkoff';
import { memberName } from '../names';
import { useSession } from '../session';
import { Facts, useMoreChips, useMoreStyles } from './pieces';

// The More tab: the pages that have no tab of their own, and leaving.

/** `needsParent` pages say so to anyone else, with a way to log in. */
const PAGES = [
  { key: 'countdown', title: 'Countdown', about: 'Run today’s chores or a routine one timed step at a time.', href: '/sync/countdown' },
  { key: 'taskSeries', title: 'Task Series Manager', about: 'Write series of tasks, see how each is going, and review what is waiting for you.', href: '/sync/more/task-series', needsParent: true },
  { key: 'familyMembers', title: 'Family Members', about: 'Names, photos, roles, and PINs.', href: '/sync/more/family-members', needsParent: true },
  { key: 'routineMarkers', title: 'Routine Markers', about: 'Note when household moments, such as getting up, happened today.', href: '/sync/more/routine-markers', needsParent: true },
  { key: 'allowanceDistribution', title: 'Allowance Distribution', about: 'See what everyone has earned, and pay it.', href: '/sync/more/allowance-distribution', needsParent: true },
  { key: 'files', title: 'Files', about: 'Everything the family has uploaded.', href: '/sync/more/files', needsParent: true },
  { key: 'settings', title: 'Settings', about: 'How this device looks, its server, and what the household has set up.', href: '/sync/more/settings' },
  { key: 'devTools', title: 'Dev Tools', about: 'What this device knows about its connection, for when something goes wrong.', href: '/sync/more/dev-tools', needsParent: true },
];

const DEVICE = Platform.isPad ? 'iPad' : 'iPhone';

export function More() {
  const { colors, styles } = useMoreStyles();
  const own = React.useMemo(() => createStyles(colors), [colors]);
  const chips = useMoreChips();
  const { family, manager, member, snapshot } = useSession();
  const { openHousehold } = useCheckingOff();
  const { isOnline } = useNetworkStatus();
  const { clearDeviceSession } = useDeviceSession();
  const { connected, pendingChanges } = useSyncState(snapshot.device.db);
  const isParent = member?.role === 'parent';

  async function logOut() {
    try {
      await manager.signOut();
    } catch {
      Alert.alert('Could not log out', 'Connect to the family server and try again.');
    }
  }

  async function reset() {
    const unsent = pendingChanges > 0 ? ` ${pendingChanges === 1 ? 'One change has' : `${pendingChanges} changes have`} not reached the server yet, and will wait on this ${DEVICE} until it is activated again.` : '';
    if (!(await confirm(`Reset this ${DEVICE}?`, `It will need the family’s access key before anyone can use it again.${unsent}`, 'Reset'))) return;
    // Without a connection the server still counts it as let in, until a parent removes it from the list of devices.
    await revokeMobileDeviceSession().catch(() => undefined);
    await clearDeviceSession();
  }

  return (
    <ScreenScaffold title="More" subtitle="The countdown, the pages for parents, and settings." accent={colors.accentMore} statusChips={chips} headerMode="compact">
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <View style={styles.card}>
          <Facts
            facts={[
              ['Logged in', member ? memberName(family, member.id) : 'Nobody'],
              ['Family server', getServerUrl()?.replace(/^https?:\/\//, '') || 'None'],
              ['Sync', !isOnline ? 'Offline' : connected ? 'Connected' : 'Reconnecting'],
              ['Waiting to send', pendingChanges === 0 ? 'Nothing' : pendingChanges === 1 ? '1 change' : `${pendingChanges} changes`],
            ]}
          />
        </View>

        <View style={own.menu}>
          {PAGES.map(({ key, title, about, href, needsParent }, index) => (
            <Pressable
              key={key}
              testID={`more-menu-${key}`}
              accessibilityRole="button"
              accessibilityLabel={`Open ${title}`}
              accessibilityHint={needsParent && !isParent ? 'Needs a parent' : undefined}
              onPress={() => router.push(href)}
              style={({ pressed }) => [own.row, index === PAGES.length - 1 && own.rowLast, pressed && own.rowPressed]}
            >
              <View style={styles.copy}>
                <Text style={own.rowTitle}>{title}</Text>
                <Text style={styles.meta}>{about}</Text>
              </View>
              <View style={own.rowEnd}>
                {needsParent && !isParent ? <Text style={own.rowBadge}>Parent</Text> : null}
                <Text style={own.rowArrow}>›</Text>
              </View>
            </Pressable>
          ))}
        </View>

        <Pressable testID="more-lock-app-button" accessibilityRole="button" onPress={() => (member ? void logOut() : openHousehold())} style={own.leave}>
          <Text style={own.leaveText}>{member ? 'Log Out' : 'Log In'}</Text>
        </Pressable>
        <Pressable testID="more-reset-device-button" accessibilityRole="button" onPress={() => void reset()} style={[own.leave, own.reset]}>
          <Text style={[own.leaveText, own.resetText]}>Reset This {DEVICE} (Re-activate)</Text>
        </Pressable>
      </ScrollView>
    </ScreenScaffold>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
    menu: { backgroundColor: colors.panelElevated, borderRadius: radii.md, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.line },
    rowLast: { borderBottomWidth: 0 },
    rowPressed: { backgroundColor: withAlpha(colors.accentMore, 0.08) },
    rowTitle: { color: colors.ink, fontWeight: '700', fontSize: 15 },
    rowEnd: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    rowBadge: { color: colors.inkMuted, fontSize: 12, fontWeight: '700' },
    rowArrow: { color: colors.inkMuted, fontSize: 20, lineHeight: 22 },
    leave: {
      minHeight: 48,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radii.sm,
      borderWidth: 1,
      borderColor: withAlpha(colors.accentCalendar, 0.24),
      backgroundColor: withAlpha(colors.accentCalendar, 0.1),
    },
    leaveText: { color: colors.accentCalendar, fontWeight: '700' },
    reset: { marginTop: -spacing.xs, borderColor: withAlpha(colors.danger, 0.24), backgroundColor: withAlpha(colors.danger, 0.1) },
    resetText: { color: colors.danger },
  });
