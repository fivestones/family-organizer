import React, { useEffect, useMemo, useState } from 'react';
import { Alert, AppState, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSyncState } from '../../../packages/data/src/powersync/status';
import { ScreenScaffold } from '../components/ScreenScaffold';
import {
  addDays, assigneesOn, completeChore, dayName, dayToDate, dismissRefusal, familyDay, isDone,
  membersOnLogin, reopenChore, useChoreDay, useFamilyMembers, useRefusals, useSetting,
} from '../lib/data';
import { useNetworkStatus } from '../providers/NetworkStatusProvider';
import { useAppTheme } from '../theme/ThemeProvider';
import { Household, memberName } from './Household';

const reasons = {
  already_claimed: 'Someone else claimed this chore first.',
  marked_not_done: 'A parent marked this not done before your checkoff arrived.',
  conflict: 'The entry changed on another device.',
  not_yours: 'This entry belongs to someone else.',
  not_allowed: 'You do not have permission to make that change.',
  column_not_allowed: 'Only a parent can change that detail.',
  invalid: 'The entry was no longer valid.',
  too_large: 'The change was too large to save at once.',
};

function useToday(schedule, zone) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => setNow(new Date());
    const timer = setInterval(refresh, 15000);
    const subscription = AppState.addEventListener('change', refresh);
    return () => { clearInterval(timer); subscription.remove(); };
  }, []);
  return familyDay(now, schedule, zone);
}

export function ChoreDay({ manager, snapshot, frozen }) {
  const { device, waiting, stranded } = snapshot;
  const active = device.principal.familyMemberId;
  const { colors } = useAppTheme();
  const { isOnline } = useNetworkStatus();
  const { connected, hasSynced, pendingChanges } = useSyncState(device.db);
  const roster = useFamilyMembers();
  const members = roster.data;
  const marker = membersOnLogin(members).find(member => member.id === snapshot.marker);
  const actor = active || marker?.id;
  const schedule = useSetting('householdSchedule');
  const zone = useSetting('householdTimeZone');
  const { data: refusals } = useRefusals();
  const today = useToday(schedule.data, zone.data);
  const [selectedDay, setDay] = useState(null);
  const day = selectedDay || today;
  const [filter, setFilter] = useState(device.principal.type === 'kid' ? active || snapshot.marker : null);
  const [panel, setPanel] = useState(null);
  const board = useChoreDay(day);
  const [saving, setSaving] = useState(null);
  const [error, setError] = useState('');
  const name = id => memberName(members, id);
  const loading = !hasSynced || roster.isLoading || board.isLoading || schedule.isLoading || zone.isLoading || board.data.day !== day;
  const past = day < today && device.principal.type !== 'parent';
  const blocked = frozen || past || !actor;
  const status = pendingChanges ? pendingChanges + (pendingChanges === 1 ? ' change waiting' : ' changes waiting')
    : !isOnline ? 'Offline' : !connected ? 'Reconnecting' : !hasSynced ? 'Syncing' : 'Synced';

  const groups = useMemo(() => {
    const people = members.filter(member => !filter || filter === member.id);
    const byMember = new Map(people.map(person => [person.id, []]));
    const date = dayToDate(day);
    for (const chore of board.data.chores) {
      const done = board.data.completions.filter(entry => entry.choreId === chore.id && isDone(entry));
      for (const id of assigneesOn(chore, date)) {
        const completion = chore.isUpForGrabs ? done[0] : done.find(entry => entry.completedBy === id);
        byMember.get(id)?.push({ chore, completion });
      }
    }
    return people.map(person => ({ person, rows: byMember.get(person.id) })).filter(group => group.rows.length);
  }, [board.data, day, filter, members]);

  function toggle(chore, memberId, completion) {
    if (blocked || saving) return;
    const apply = async () => {
      setError('');
      setSaving(chore.id);
      try {
        const input = { day, choreId: chore.id, memberId, markedBy: actor };
        const result = completion
          ? await reopenChore(input)
          : await completeChore({ ...input, earlyFor: day > today ? day : undefined });
        if (result.status === 'claimed') setError(name(result.claimedBy) + ' already claimed this chore.');
      } catch (e) {
        setError(e.message || 'Could not save this change.');
      } finally {
        setSaving(null);
      }
    };
    if (!completion && day > today) {
      Alert.alert('Complete early?', name(memberId) + ' will get credit for ' + dayName(day, 'full') + '.', [
        { text: 'Cancel', style: 'cancel' }, { text: 'Complete early', onPress: apply },
      ]);
    } else void apply();
  }

  const ink = { color: colors.ink };
  const muted = { color: colors.inkMuted };
  const problem = error || (board.error || roster.error || schedule.error || zone.error ? 'Could not read local family data.' : '');
  return (
    <ScreenScaffold title="Chores" headerMode="compact" layoutMode="compact" accent={colors.accentChores}
      statusChips={[{ label: status, tone: connected && !pendingChanges ? 'success' : 'warning' }]}
      headerAction={
        <Pressable accessibilityRole="button" testID="sync-account" onPress={() => setPanel('login')} hitSlop={8}>
          <Text style={[styles.account, { color: colors.canvasText }]} numberOfLines={1}>{active ? name(active) + '  ▾' : 'Sign in  ›'}</Text>
        </Pressable>
      }>
      <View style={styles.frame}>
        <View style={styles.row}>
          <Pressable accessibilityRole="button" accessibilityLabel="Previous day" onPress={() => setDay(addDays(day, -1))} style={styles.arrow}>
            <Text style={[styles.chevron, ink]}>‹</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={dayName(day, 'full', { today })} accessibilityHint="Go to today" style={styles.date} onPress={() => setDay(null)}>
            <Text style={[styles.heading, ink]}>{dayName(day, 'short', { today })}</Text>
            <Text style={[styles.dateHint, muted]}>{day === today ? 'Today' : 'Back to today'}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Next day" onPress={() => setDay(addDays(day, 1))} style={styles.arrow}>
            <Text style={[styles.chevron, ink]}>›</Text>
          </Pressable>
        </View>
        <View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
            {[null, ...members.map(member => member.id)].map(id => (
              <Pressable key={id || 'all'} testID={'sync-filter-' + (id || 'all')} accessibilityRole="button"
                accessibilityState={{ selected: filter === id }} onPress={() => setFilter(id)}
                style={[styles.pill, { backgroundColor: filter === id ? colors.canvas : colors.panel }]}>
                <Text style={[styles.label, { color: filter === id ? colors.canvasText : colors.ink }]}>{id ? name(id) : 'Family'}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
        {/* Pinned above the list, so that whoever has scrolled down to a chore still sees what happened to it. */}
        {(!!problem || waiting.length + stranded.length + refusals.length > 0) && <ScrollView style={styles.notices} contentContainerStyle={styles.noticeList}>
          {!!problem && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{problem}</Text>}
          {waiting.map(item => <Text key={item.principal.familyMemberId} style={ink}>
            {name(item.principal.familyMemberId)} needs to sign in again to send {item.count} pending {item.count === 1 ? 'change' : 'changes'}.
          </Text>)}
          {!!stranded.length && <Text style={ink}>The family database was replaced. {stranded.reduce((n, item) => n + item.count, 0)} previous changes could not be sent.</Text>}
          {refusals.map(item => (
            <View key={item.id} style={[styles.card, { backgroundColor: colors.panel }]}>
              <Text style={[styles.flex, ink]}>Change declined. {reasons[item.reason]}</Text>
              <Pressable accessibilityRole="button" onPress={() => dismissRefusal(item.id).catch(e => setError(e.message))} hitSlop={10}>
                <Text style={[styles.label, ink]}>Dismiss</Text>
              </Pressable>
            </View>
          ))}
        </ScrollView>}
        <ScrollView style={styles.flex} contentContainerStyle={styles.list}>
          {frozen ? <Text style={ink}>Changes are paused on the family server.</Text>
            : past ? <Text style={muted}>A parent can change past days.</Text>
            : !active && <View style={[styles.card, { backgroundColor: colors.panel }]}>
              <Pressable accessibilityRole="button" testID="sync-pick" onPress={() => setPanel('pick')} style={styles.flex} hitSlop={8}>
                <Text style={[styles.label, ink]}>{marker ? 'Checking off as ' + name(marker.id) + '  ▾' : 'Pick your name to check off chores  ›'}</Text>
              </Pressable>
              {marker && <Pressable accessibilityRole="button" onPress={() => manager.pick(null)} hitSlop={8}>
                <Text style={[styles.label, muted]}>Finish</Text>
              </Pressable>}
            </View>}
          {loading ? <Text style={muted}>{connected ? 'Loading chores…' : 'Waiting for the first sync…'}</Text>
            : !groups.length ? <Text style={muted}>No chores scheduled for this day.</Text>
            : groups.map(({ person, rows }) => (
              <View key={person.id} style={styles.group}>
                <View style={styles.row}>
                  <View style={[styles.dot, { backgroundColor: person.color || colors.accentChores }]} />
                  <Text style={[styles.heading, styles.flex, ink]}>{name(person.id)}</Text>
                  <Text style={[styles.label, muted]}>{rows.filter(row => row.completion).length} of {rows.length} done</Text>
                </View>
                {rows.map(({ chore, completion }) => {
                  const claimed = completion && completion.completedBy !== person.id;
                  const disabled = !!(blocked || claimed || saving);
                  const note = claimed ? 'Claimed by ' + name(completion.completedBy)
                    : completion?.markedBy ? 'Recorded by ' + name(completion.markedBy)
                    : chore.isUpForGrabs && !completion ? 'Up for grabs' : null;
                  return (
                    <Pressable key={chore.id} testID={'sync-chore-' + person.id + '-' + chore.id}
                      accessibilityRole="checkbox" accessibilityState={{ checked: !!completion, disabled }}
                      accessibilityLabel={[chore.title, name(person.id), note].filter(Boolean).join(', ')}
                      disabled={disabled} onPress={() => toggle(chore, person.id, completion)}
                      style={({ pressed }) => [styles.card, { backgroundColor: colors.panel, opacity: pressed || saving === chore.id ? 0.65 : 1 }]}>
                      <View style={[styles.check, { borderColor: completion ? colors.success : colors.line, backgroundColor: completion ? colors.success : colors.panel }]}>
                        {completion && <Text style={styles.tick}>✓</Text>}
                      </View>
                      <View style={styles.flex}>
                        <Text style={[styles.task, completion ? muted : ink]}>{chore.title}</Text>
                        {note && <Text style={[styles.note, muted]}>{note}</Text>}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            ))}
        </ScrollView>
      </View>
      {panel && <Household manager={manager} members={members} active={active} picking={panel === 'pick'} schedule={schedule.data} zone={zone.data} onClose={() => setPanel(null)} />}
    </ScreenScaffold>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  frame: { flex: 1, width: '100%', maxWidth: 800, alignSelf: 'center', gap: 12 },
  account: { fontWeight: '700', fontSize: 16, paddingVertical: 5 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  arrow: { height: 46, width: 46, justifyContent: 'center', alignItems: 'center' },
  chevron: { fontSize: 32, lineHeight: 36 },
  date: { flex: 1, alignItems: 'center' },
  dateHint: { fontSize: 12, fontWeight: '600', marginTop: 3 },
  heading: { fontSize: 19, fontWeight: '800' },
  label: { fontSize: 14, fontWeight: '700' },
  filters: { gap: 8, paddingVertical: 2 },
  pill: { justifyContent: 'center', minHeight: 44, borderRadius: 22, paddingHorizontal: 18 },
  notices: { flexGrow: 0, flexShrink: 0, maxHeight: '40%' },
  noticeList: { gap: 10 },
  list: { gap: 16, paddingBottom: 44 },
  group: { gap: 10, paddingTop: 6 },
  dot: { height: 12, width: 12, borderRadius: 6 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 17, minHeight: 62 },
  task: { fontSize: 17, fontWeight: '600' },
  note: { marginTop: 4, fontSize: 13 },
  check: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 2 },
  tick: { color: '#fff', fontSize: 17, fontWeight: '800' },
});
