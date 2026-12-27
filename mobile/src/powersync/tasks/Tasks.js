import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { AvatarPhotoImage } from '../../components/AvatarPhotoImage';
import { dayName, membersOnLogin, pullSeriesForward, taskStatusLabel, undoSeriesPullForward, useChores, useTaskSeriesWithTasks } from '../../lib/data';
import { useAppTheme } from '../../theme/ThemeProvider';
import { radii, shadows, spacing, withAlpha } from '../../theme/tokens';
import { CheckingOffStrip, useCheckingOff } from '../CheckingOff';
import { createInitials, memberName } from '../names';
import { Notices } from '../Notices';
import { createSheetStyles, DayPicker, MemberPicker } from '../Pickers';
import { useSession } from '../session';
import { SyncState } from '../SyncState';
import { useFamilyDay, useShownDay } from '../time';
import { useViewedMember } from '../viewed';
import { openDiscussion, openSeries, openTask, openTaskHistory } from './open';
import { Pill, single, useIsNarrow } from './pieces';
import { driftTone, memberSeries, pullLater } from './tasks-data';

// The old Tasks tab, with its reads and writes on PowerSync.

const FILTER_OPTIONS = [
  { key: 'active_now', label: 'Active' },
  { key: 'future', label: 'Future' },
  { key: 'finished', label: 'Finished' },
  { key: 'all', label: 'All' },
];

const formatPossessive = (name) => (name.endsWith('s') ? `${name}' tasks` : `${name}'s tasks`);

export function Tasks() {
  const { colors } = useAppTheme();
  const isNarrow = useIsNarrow();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { family, frozen, member: currentUser } = useSession();
  const { openHousehold } = useCheckingOff();
  const clock = useFamilyDay();
  const { today } = clock;
  const [day, chooseDay] = useShownDay(today);
  const [viewedMember, viewMember] = useViewedMember();
  const [memberDropdownVisible, setMemberDropdownVisible] = useState(false);
  const [filter, setFilter] = useState('active_now');
  const [filterDropdownVisible, setFilterDropdownVisible] = useState(false);
  const [dateDropdownVisible, setDateDropdownVisible] = useState(false);
  const [pulled, setPulled] = useState(null);
  const [isPulling, setIsPulling] = useState(false);
  const [target, setTarget] = useState(null);
  const scrollViewRef = useRef(null);
  const cardTops = useRef({});

  const memberId = viewedMember?.id || '';
  const viewedName = viewedMember ? memberName(family, memberId) : 'Member';

  const allSeries = useTaskSeriesWithTasks();
  const chores = useChores();
  const error = allSeries.error || chores.error || clock.error;
  const isLoading = !error && (allSeries.isLoading || chores.isLoading || clock.isLoading);
  const items = useMemo(() => (isLoading ? [] : memberSeries(allSeries.data, chores.data, memberId, day, today)), [allSeries.data, chores.data, day, isLoading, memberId, today]);
  const shown = filter === 'all' ? items : items.filter((item) => item.status === filter);
  const active = items.filter((item) => item.status === 'active_now');
  const due = active.reduce((sum, item) => sum + item.scheduled.length, 0);
  const filterLabel = FILTER_OPTIONS.find((option) => option.key === filter).label;

  const people = useMemo(() => {
    const listed = new Set([memberId, ...membersOnLogin(family).map((person) => person.id), ...allSeries.data.map(({ series }) => series.familyMemberId)]);
    return family.filter((person) => listed.has(person.id));
  }, [allSeries.data, family, memberId]);

  // Another tab opens this one on a person, a series or a task. What it asked for is taken once and put away, so that
  // asking for the same thing again is seen again.
  const params = useLocalSearchParams();
  const [askedMemberId, askedSeriesId, askedTaskId] = [single(params.memberId), single(params.scrollToSeriesId), single(params.scrollToTaskId)];
  useEffect(() => {
    if (!askedMemberId && !askedSeriesId) return;
    if (askedMemberId) viewMember(askedMemberId);
    if (askedSeriesId) setTarget({ seriesId: askedSeriesId, taskId: askedTaskId });
    router.setParams({ memberId: undefined, scrollToSeriesId: undefined, scrollToTaskId: undefined });
  }, [askedMemberId, askedSeriesId, askedTaskId, viewMember]);

  const found = target && items.find((item) => item.series.id === target.seriesId);
  const isTargetShown = Boolean(found) && (filter === 'all' || found.status === filter);
  useEffect(() => {
    if (!found) return undefined;
    if (!isTargetShown) {
      setFilter('all');
      return undefined;
    }
    // It stands out for a moment, and then the tab is as it always is.
    const highlight = setTimeout(() => setTarget(null), 2500);
    // Once the cards have been laid out.
    const scroll = setTimeout(() => {
      const top = cardTops.current[target.seriesId];
      if (top != null) scrollViewRef.current?.scrollTo({ y: Math.max(0, top - 80), animated: true });
    }, 400);
    return () => {
      clearTimeout(highlight);
      clearTimeout(scroll);
    };
  }, [Boolean(found), isTargetShown, target]); // eslint-disable-line react-hooks/exhaustive-deps

  async function pullForward(item) {
    setIsPulling(true);
    try {
      await pullSeriesForward(item.series.id, item.pullable, item.chore?.id || null);
      setPulled({ seriesId: item.series.id, name: item.series.name || 'Untitled series', day: item.pullable.day });
    } catch (problem) {
      Alert.alert('Unable to pull tasks forward', problem?.message || 'Please try again.');
    } finally {
      setIsPulling(false);
    }
  }

  async function undoPull() {
    setIsPulling(true);
    try {
      await undoSeriesPullForward(pulled.seriesId);
      setPulled(null);
    } catch (problem) {
      Alert.alert('Unable to undo', problem?.message || 'Please try again.');
    } finally {
      setIsPulling(false);
    }
  }

  // A message is someone's own, so a discussion needs whoever it is to log in.
  const discuss = (series) => (currentUser ? openDiscussion(series) : openHousehold());

  const stats = (
    <View style={styles.statsRow}>
      <View style={styles.statPill}>
        <Ionicons name="list" size={14} color={colors.accentTasks} />
        <Text style={styles.statValue}>{active.length}</Text>
        <Text style={styles.statLabel}>Series</Text>
      </View>
      {due > 0 ? (
        <View style={styles.statPill}>
          <Ionicons name="checkbox-outline" size={14} color={colors.accentTasks} />
          <Text style={styles.statValue}>{due}</Text>
          <Text style={styles.statLabel}>Due</Text>
        </View>
      ) : null}
    </View>
  );

  const filterButton = (
    <Pressable
      testID="tasks-filter-button"
      accessibilityRole="button"
      accessibilityLabel={`Filter: ${filterLabel}. Tap to change.`}
      onPress={() => setFilterDropdownVisible(true)}
      style={styles.filterButton}
    >
      <Ionicons name="funnel-outline" size={14} color={colors.accentTasks} />
      <Text style={styles.filterButtonText}>{filterLabel}</Text>
      <Ionicons name="chevron-down" size={12} color={colors.accentTasks} />
    </Pressable>
  );

  const actionButton = (label, onPress, { testID, primary = false, disabled = false } = {}) => (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.actionButton, primary && styles.actionButtonPrimary, disabled && styles.faint]}
    >
      <Text style={[styles.actionButtonText, primary && styles.actionButtonTextPrimary]}>{label}</Text>
    </Pressable>
  );

  function seriesCard(item) {
    const { series } = item;
    const later = pullLater(item, day, today);
    const drift = <Pill label={item.drift.label} tone={driftTone(item.drift)} accent={colors.accentTasks} />;
    return (
      <View
        key={series.id}
        testID={`tasks-series-${series.id}`}
        onLayout={(event) => {
          cardTops.current[series.id] = event.nativeEvent.layout.y;
        }}
        style={[styles.card, target?.seriesId === series.id && styles.highlighted]}
      >
        <View style={isNarrow ? styles.stacked : styles.between}>
          <View style={isNarrow ? null : styles.flex}>
            <Text style={styles.seriesTitle}>{series.name || 'Untitled series'}</Text>
            <Text style={styles.cardBody}>
              {item.chore?.title || 'Task series'}
              {item.pullable ? ` • Next ${dayName(item.pullable.day, 'short', { today })}` : ''}
            </Text>
          </View>
          {drift}
        </View>

        <View style={styles.between}>
          <Text style={styles.tinyLabel}>Tasks {item.completedTasks}/{item.totalTasks}</Text>
          <Text style={styles.tinyLabel}>Days {item.completedBlocks}/{item.totalBlocks}</Text>
        </View>
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${Math.max(8, (item.completedTasks / Math.max(item.totalTasks, 1)) * 100)}%` }]} />
        </View>

        {item.scheduled.length > 0 ? (
          <View style={styles.taskList}>
            <Text style={styles.eyebrow}>{day === today ? 'Current Tasks' : `Tasks for ${dayName(day, 'short', { today })}`}</Text>
            {item.scheduled.map((task) => (
              <Pressable
                key={task.id}
                testID={`tasks-task-${task.id}`}
                accessibilityRole="button"
                onPress={() => openTask({ taskId: task.id, seriesId: series.id, date: day })}
                style={[styles.taskRow, isNarrow ? styles.stackedRow : styles.between, target?.taskId === task.id && styles.highlighted]}
              >
                <Text style={[styles.taskTitle, !isNarrow && styles.flex]} numberOfLines={isNarrow ? 3 : 2}>{task.title || 'Untitled'}</Text>
                <Text style={styles.taskMeta}>{taskStatusLabel(task.workflowState)}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        <View style={styles.taskActionRow}>
          {actionButton('Open Checklist', () => openSeries({ seriesId: series.id, date: day, memberId }), { testID: `tasks-tab-open-checklist-${series.id}` })}
          {actionButton('History', () => openTaskHistory({ seriesId: series.id, title: series.name || 'Task Series History' }), { testID: `tasks-tab-open-history-${series.id}` })}
          {actionButton('Discussion', () => void discuss(series), { testID: `tasks-tab-open-discussion-${series.id}` })}
          {/* Which sitting comes next is a parent's to say. */}
          {item.canPullNow && currentUser?.role === 'parent'
            ? actionButton('Pull Forward', () => void pullForward(item), { testID: `tasks-tab-pull-${series.id}`, primary: true, disabled: isPulling || frozen })
            : null}
        </View>
        {later && currentUser?.role === 'parent' ? <Text style={styles.cardBody}>{later}</Text> : null}
      </View>
    );
  }

  const message = (text) => (
    <View style={styles.card}>
      <Text style={styles.cardBody}>{text}</Text>
    </View>
  );

  return (
    <>
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        <View style={styles.root}>
          <View style={styles.topBar}>
            <Pressable
              testID="tasks-member-switcher"
              accessibilityRole="button"
              accessibilityLabel={`Viewing ${viewedName}. Tap to choose a family member.`}
              onPress={() => setMemberDropdownVisible(true)}
              style={[styles.topBarMemberTouchable, isNarrow && styles.flex]}
            >
              <AvatarPhotoImage
                photoUrls={viewedMember?.photoUrls}
                preferredSize="320"
                style={styles.topBarAvatar}
                fallback={
                  <View style={styles.topBarAvatarFallback}>
                    <Text style={styles.topBarAvatarFallbackText}>{createInitials(viewedName)}</Text>
                  </View>
                }
              />
              <Text style={[styles.topBarTitle, !isNarrow && styles.topBarTitleWide]} numberOfLines={1}>
                {viewedMember ? formatPossessive(viewedName) : 'Tasks'}
              </Text>
            </Pressable>

            {isNarrow ? null : stats}
            {isNarrow ? null : <SyncState />}
            {isNarrow ? null : filterButton}

            <Pressable
              testID="tasks-date-picker"
              accessibilityRole="button"
              accessibilityLabel={`Selected date: ${dayName(day, 'full', { today })}. Tap to change.`}
              onPress={() => setDateDropdownVisible(true)}
              style={styles.topBarRight}
            >
              <Text style={styles.topBarDate}>{dayName(day, 'short', { today })}</Text>
              <Ionicons name="chevron-down" size={14} color={colors.canvasTextMuted} />
            </Pressable>
          </View>
          {isNarrow ? (
            <View style={styles.topBarSecondRow}>
              {stats}
              <SyncState />
              {filterButton}
            </View>
          ) : null}

          <View style={styles.contentShell}>
            <View style={styles.contentGlow} />
            <Notices style={styles.notices} />
            <ScrollView ref={scrollViewRef} style={styles.flex} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
              <CheckingOffStrip onPick={(person) => viewMember(person.id)} />

              {pulled ? (
                <View style={styles.card}>
                  <Text style={styles.cardBody}>{pulled.name}: the tasks for {dayName(pulled.day, 'full', { today })} were pulled forward.</Text>
                  {actionButton('Undo', () => void undoPull(), { testID: 'tasks-tab-undo-pull', primary: true, disabled: isPulling || frozen })}
                </View>
              ) : null}

              {error ? message(error.message || 'Failed to load task series')
                : isLoading ? message('Loading task series…')
                : shown.length === 0 ? message('No task series match this filter.')
                : shown.map(seriesCard)}
            </ScrollView>
          </View>
        </View>
      </SafeAreaView>

      <MemberPicker
        visible={memberDropdownVisible}
        heading="Choose a family member"
        members={people}
        selectedId={memberId}
        labelFor={(name) => `View ${name}'s tasks`}
        accent={colors.accentTasks}
        onPick={viewMember}
        onClose={() => setMemberDropdownVisible(false)}
      />

      <Modal visible={filterDropdownVisible} transparent animationType="fade" onRequestClose={() => setFilterDropdownVisible(false)}>
        <Pressable style={styles.overlay} onPress={() => setFilterDropdownVisible(false)}>
          <View style={styles.sheet}>
            <Text style={styles.heading}>Filter task series</Text>
            {FILTER_OPTIONS.map(({ key, label }) => {
              const isSelected = filter === key;
              return (
                <Pressable
                  key={key}
                  testID={`tasks-filter-${key}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => {
                    setFilter(key);
                    setTarget(null);
                    setFilterDropdownVisible(false);
                  }}
                  style={[styles.filterRow, isSelected && styles.filterRowSelected]}
                >
                  <Text style={[styles.filterRowText, isSelected && styles.filterRowTextSelected]}>{label}</Text>
                  {isSelected ? <Ionicons name="checkmark-circle" size={18} color={colors.accentTasks} /> : null}
                </Pressable>
              );
            })}
          </View>
        </Pressable>
      </Modal>

      <DayPicker
        visible={dateDropdownVisible}
        day={day}
        today={today}
        testID="tasks-date-chip"
        labelFor={(name) => `View tasks for ${name}`}
        accent={colors.accentTasks}
        onPick={chooseDay}
        onClose={() => setDateDropdownVisible(false)}
      />
    </>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
    ...createSheetStyles(colors),
    flex: { flex: 1, minWidth: 0 },
    faint: { opacity: 0.5 },
    safeArea: { flex: 1, backgroundColor: colors.canvasStrong },
    root: { flex: 1, backgroundColor: colors.canvasStrong },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      backgroundColor: colors.canvas,
      gap: spacing.sm,
    },
    topBarSecondRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.sm,
      backgroundColor: colors.canvas,
      gap: spacing.sm,
    },
    topBarMemberTouchable: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minWidth: 0 },
    topBarAvatar: { width: 40, height: 40, borderRadius: 20 },
    topBarAvatarFallback: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: withAlpha(colors.canvasText, 0.12),
    },
    topBarAvatarFallbackText: { color: colors.canvasText, fontWeight: '800', fontSize: 14 },
    topBarTitle: { color: colors.canvasText, fontSize: 20, fontWeight: '800', flexShrink: 1 },
    topBarTitleWide: { maxWidth: 260 },
    statsRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs, flexGrow: 1 },
    statPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 7,
      borderRadius: radii.pill,
      backgroundColor: withAlpha(colors.canvasText, 0.08),
      borderWidth: 1,
      borderColor: withAlpha(colors.canvasText, 0.06),
    },
    statValue: { color: colors.canvasText, fontSize: 14, fontWeight: '800' },
    statLabel: { color: colors.canvasTextMuted, fontSize: 12, fontWeight: '600' },
    filterButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: withAlpha(colors.accentTasks, 0.22),
      backgroundColor: withAlpha(colors.accentTasks, 0.1),
    },
    filterButtonText: { color: colors.canvasText, fontSize: 12, fontWeight: '800' },
    topBarRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: radii.pill,
      backgroundColor: withAlpha(colors.canvasText, 0.06),
    },
    topBarDate: { color: colors.canvasTextMuted, fontSize: 13, fontWeight: '700' },
    contentShell: { flex: 1, backgroundColor: colors.bg, borderTopLeftRadius: radii.lg, borderTopRightRadius: radii.lg, overflow: 'hidden' },
    contentGlow: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      height: 48,
      backgroundColor: colors.bg,
      borderTopLeftRadius: radii.lg,
      borderTopRightRadius: radii.lg,
      ...shadows.card,
    },
    notices: { marginHorizontal: spacing.md, marginTop: spacing.md },
    scrollContent: { padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xxl },
    card: {
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.panelElevated,
      padding: spacing.md,
      gap: spacing.sm,
      ...shadows.card,
    },
    highlighted: { borderColor: withAlpha(colors.accentTasks, 0.5), backgroundColor: withAlpha(colors.accentTasks, 0.06) },
    seriesTitle: { color: colors.ink, fontWeight: '800', fontSize: 16 },
    cardBody: { color: colors.inkMuted, fontSize: 13, lineHeight: 18 },
    between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    stacked: { gap: spacing.sm },
    stackedRow: { gap: 2 },
    tinyLabel: { color: colors.inkMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
    eyebrow: { color: colors.inkMuted, fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.8 },
    progressTrack: { height: 8, borderRadius: radii.pill, backgroundColor: withAlpha(colors.ink, 0.08), overflow: 'hidden' },
    progressFill: { height: '100%', borderRadius: radii.pill, backgroundColor: colors.accentTasks },
    taskList: { gap: spacing.sm },
    taskRow: { borderRadius: radii.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.panel, padding: spacing.md },
    taskTitle: { color: colors.ink, fontSize: 15, fontWeight: '800' },
    taskMeta: { color: colors.inkMuted, fontSize: 12, lineHeight: 16 },
    taskActionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    actionButton: {
      minHeight: 40,
      paddingHorizontal: spacing.md,
      borderRadius: radii.pill,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: withAlpha(colors.accentTasks, 0.22),
      backgroundColor: colors.panel,
    },
    actionButtonPrimary: { backgroundColor: colors.accentTasks, borderColor: colors.accentTasks },
    actionButtonText: { color: colors.ink, fontWeight: '800', fontSize: 13 },
    actionButtonTextPrimary: { color: colors.onAccent },
    filterRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 10, paddingHorizontal: spacing.sm, borderRadius: radii.md },
    filterRowSelected: { backgroundColor: withAlpha(colors.accentTasks, 0.08) },
    filterRowText: { flex: 1, color: colors.ink, fontSize: 15, fontWeight: '700' },
    filterRowTextSelected: { color: colors.accentTasks },
  });
