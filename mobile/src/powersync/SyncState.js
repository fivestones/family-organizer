import React from 'react';
import { Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSyncState } from '../../../packages/data/src/powersync/status';
import { useNetworkStatus } from '../providers/NetworkStatusProvider';
import { useAppTheme } from '../theme/ThemeProvider';
import { useSession } from './session';

/**
 * Whether what is on this screen has reached the family's server, in a few words. `iconOnly` is for a screen with no
 * room for them, and `quiet` is its color with nothing to report, on a screen whose top is not the dark one.
 */
export function SyncState({ iconOnly = false, quiet }) {
  const { snapshot } = useSession();
  const { isOnline } = useNetworkStatus();
  const { colors } = useAppTheme();
  const { connected, hasSynced, pendingChanges } = useSyncState(snapshot.device.db);
  const [label, icon] = pendingChanges ? [pendingChanges === 1 ? '1 change waiting' : `${pendingChanges} changes waiting`, isOnline ? 'cloud-upload-outline' : 'cloud-offline-outline']
    : !isOnline ? ['Offline', 'cloud-offline-outline']
    : !connected ? ['Reconnecting', 'refresh-outline']
    : !hasSynced ? ['Syncing', 'refresh-outline']
    : ['Synced', 'cloud-done-outline'];
  const color = label === 'Synced' ? quiet || colors.canvasTextMuted : colors.warning;
  return (
    <View testID="sync-state" accessible accessibilityLabel={label} accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <Ionicons name={icon} size={iconOnly ? 18 : 14} color={color} />
      {iconOnly ? null : <Text style={{ color, fontSize: 12, lineHeight: 18, fontWeight: '700' }}>{label}</Text>}
    </View>
  );
}
