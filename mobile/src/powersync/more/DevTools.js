import React, { useEffect, useState } from 'react';
import { ScrollView, Share, Text, View } from 'react-native';
import { useSyncState } from '../../../../packages/data/src/powersync/status';
import { CLIENT_BUILD } from '../../../../packages/data/src/session/check-in';
import { clearDiagnosticsTimeline, formatDiagnosticDetails, getDiagnosticsTimeline, subscribeDiagnosticsTimeline } from '../../lib/diagnostics';
import { momentName } from '../../lib/data';
import { getServerConfig, getServerUrl } from '../../lib/server-url';
import { useDeviceSession } from '../../providers/DeviceSessionProvider';
import { useNetworkStatus } from '../../providers/NetworkStatusProvider';
import { confirm } from '../checkoff';
import { memberName } from '../names';
import { useSession } from '../session';
import { Button } from '../tasks/pieces';
import { Facts, MorePage, ParentOnly, useMoreStyles } from './pieces';

// What this device knows about its own session and sync, and what has happened to them, to share when something is wrong.

const NAME = 'Dev Tools';
const SHOWN = 60;

export function DevTools() {
  return (
    <ParentOnly title={NAME} why="Log in as a parent to see what this device knows about its connection.">
      <Snapshot />
    </ParentOnly>
  );
}

const yesNo = (value) => (value ? 'Yes' : 'No');

function Snapshot() {
  const { styles } = useMoreStyles();
  const { family, frozen, member, snapshot } = useSession();
  const { isOnline } = useNetworkStatus();
  const { deviceSessionToken, networkValidated } = useDeviceSession();
  const { connected, hasSynced, pendingChanges } = useSyncState(snapshot.device.db);
  const [events, setEvents] = useState(getDiagnosticsTimeline);
  useEffect(() => subscribeDiagnosticsTimeline(setEvents), []);
  const config = getServerConfig();
  const lastSyncedAt = snapshot.device.db.currentStatus?.lastSyncedAt;
  const asleep = [...snapshot.waiting, ...snapshot.stranded];

  return (
    <MorePage title={NAME} subtitle="What this device knows about its session and its sync.">
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <View style={styles.card} testID="dev-session">
          <Text style={styles.sectionTitle}>Session</Text>
          <Facts
            facts={[
              ['Logged in', memberName(family, member.id)],
              ['Role', member.role],
              ['Login ends by itself', snapshot.ends ? `After ${Math.round(snapshot.ends.idleMs / 60000)} minutes unused` : 'No'],
              ['Goes back to', snapshot.restsOn?.familyMemberId ? memberName(family, snapshot.restsOn.familyMemberId) : 'Nobody'],
              ['Device token', deviceSessionToken ? 'Present' : 'Missing'],
              ['Checked by the server since it opened', yesNo(networkValidated)],
            ]}
          />
        </View>

        <View style={styles.card} testID="dev-sync">
          <Text style={styles.sectionTitle}>Sync</Text>
          <Facts
            facts={[
              ['Server', getServerUrl() || 'None'],
              ['Build', String(CLIENT_BUILD)],
              ['Data generation', String(config?.dataGeneration ?? 'Unknown')],
              ['Online', yesNo(isOnline)],
              ['In touch with the sync service', yesNo(connected)],
              ['Has all of the family’s data', yesNo(hasSynced)],
              ['Last synced', lastSyncedAt ? momentName(lastSyncedAt, 'short') : 'Not since it opened'],
              ['Changes waiting to send', String(pendingChanges)],
              ['Changes waiting for someone else’s login', String(asleep.reduce((sum, { count }) => sum + count, 0))],
              ['Changes paused by the server', yesNo(frozen)],
            ]}
          />
        </View>

        <View style={styles.card} testID="dev-timeline">
          <View style={styles.cardTop}>
            <Text style={[styles.sectionTitle, styles.copy]}>What Happened</Text>
            <Text style={styles.meta}>{events.length === 1 ? '1 event' : `${events.length} events`}</Text>
          </View>
          <View style={styles.line}>
            <Button label="Share" accessibilityLabel="Share what happened" disabled={events.length === 0} onPress={() => void Share.share({ title: 'Family Organizer diagnostics', message: JSON.stringify(events, null, 2) }).catch(() => undefined)} />
            <Button label="Clear" accessibilityLabel="Clear what happened" disabled={events.length === 0} onPress={async () => { if (await confirm('Clear what happened?', 'It cannot be brought back.', 'Clear')) clearDiagnosticsTimeline(); }} />
          </View>
          {events.length === 0 ? <Text style={styles.body}>Nothing has been noted yet.</Text> : null}
          {events.slice(-SHOWN).reverse().map((event) => (
            <View key={event.id} style={{ gap: 2 }}>
              <View style={styles.fact}>
                <Text style={[styles.factValue, { textAlign: 'left' }]}>{event.type.replace(/_/g, ' ')} · {event.phase}</Text>
                <Text style={styles.meta}>{new Date(event.ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}</Text>
              </View>
              {formatDiagnosticDetails(event.details) ? <Text style={styles.meta}>{formatDiagnosticDetails(event.details)}</Text> : null}
            </View>
          ))}
        </View>
      </ScrollView>
    </MorePage>
  );
}
