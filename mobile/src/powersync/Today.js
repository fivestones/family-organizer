import React, { useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { formatBalances } from '../../../lib/money-format';
import { AvatarPhotoImage } from '../components/AvatarPhotoImage';
import { usePhotoUri } from '../hooks/usePhotoUri';
import {
  dayName,
  dayToDate,
  latestUpdate,
  taskStatusLabel,
  useCalendar,
  useChoreBoard,
  useCurrencies,
  useEnvelopes,
  useMessageThreads,
  useRefusals,
  useTaskSeriesWithTasks,
  useUnitDefinitions,
  xpForDay,
} from '../lib/data';
import { getPhotoKey } from '../lib/photo-urls';
import { useAppTheme } from '../theme/ThemeProvider';
import { radii, shadows, spacing, withAlpha } from '../theme/tokens';
import { CheckingOffStrip } from './CheckingOff';
import { useCheckoff } from './checkoff';
import { Declined, DeclinedPointer, useDeclinedWords } from './Declined';
import { createInitials, memberName } from './names';
import { Notices } from './Notices';
import { DayPicker, MemberPicker } from './Pickers';
import { useSession } from './session';
import { SyncState } from './SyncState';
import { useFamilyDay, useShownDay } from './time';
import { openSeries } from './tasks/open';
import { choreRows, taskCards, totalHeld, unreadThreads, upcomingEvents } from './today-data';
import { cardHeights, GAP, planHeights, splitWidth } from './today-grid';
import { membersToView, useViewedMember } from './viewed';

// The old Today tab, with its reads and writes on PowerSync. On a wide screen its four cards share one screenful, as
// they did. A phone is too narrow for two of them side by side, so there they are full width, one under another.

const NOTHING = [];
const possessive = (name) => (name.endsWith('s') ? `${name}'` : `${name}'s`);
const counted = (count, thing) => `${count} ${thing}${count === 1 ? '' : 's'}`;

export function Today() {
  const { colors, themeName } = useAppTheme();
  const isDark = themeName === 'dark';
  const isNarrow = useWindowDimensions().width < 720;
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const { family, member: currentUser } = useSession();
  const clock = useFamilyDay();
  const { today } = clock;
  const [day, chooseDay] = useShownDay(today);
  const [viewedMember, viewMember] = useViewedMember();
  const [memberDropdownVisible, setMemberDropdownVisible] = useState(false);
  const [dateDropdownVisible, setDateDropdownVisible] = useState(false);
  const [grid, setGrid] = useState(null);

  const memberId = viewedMember?.id || '';
  const viewedName = viewedMember ? memberName(family, memberId) : 'Family member';
  const photoUri = usePhotoUri(getPhotoKey(viewedMember?.photoUrls, '1200'));

  const board = useChoreBoard(day);
  const series = useTaskSeriesWithTasks();
  const calendar = useCalendar();
  const { data: threads } = useMessageThreads({ enabled: Boolean(currentUser) });
  const { data: refusals } = useRefusals();
  const { titleOf } = useDeclinedWords();
  const { data: envelopes } = useEnvelopes(memberId || null);
  const { data: units } = useUnitDefinitions();
  const { data: currencies } = useCurrencies();

  const error = board.error || clock.error;
  // Until the day just chosen has been read, the board is still the last one's.
  const isLoading = !error && (board.isLoading || board.data.day !== day || clock.isLoading);
  const chores = isLoading ? NOTHING : board.data.chores;
  const completions = isLoading ? NOTHING : board.data.completions;

  const people = useMemo(() => membersToView(family, chores, dayToDate(day), memberId), [chores, day, family, memberId]);
  const xp = useMemo(() => xpForDay(chores, completions, [memberId], dayToDate(day))[memberId] || { current: 0, possible: 0 }, [chores, completions, day, memberId]);
  const { open, done } = useMemo(() => choreRows(chores, completions, day, memberId), [chores, completions, day, memberId]);
  const { cards, feedback, feedbackSeriesId } = useMemo(() => taskCards(chores, series.data, day, memberId, today), [chores, day, memberId, series.data, today]);
  const events = useMemo(() => upcomingEvents(calendar.data.items, day, memberId, today), [calendar.data.items, day, memberId, today]);
  const unread = useMemo(() => unreadThreads(threads, family, memberId), [family, memberId, threads]);
  const held = Object.entries(totalHeld(envelopes, currencies.main)).map(([code, amount]) => formatBalances({ [code]: amount }, units)).join(' · ') || 'Empty';

  const { isPastForThem, isReadOnly, notices, pendingChoreIds, toggle } = useCheckoff({ day, today, memberId, onAsk: () => viewMember(memberId) });

  // Up for grabs and taken by someone else, a chore stays in the list, but it is not left to do.
  const choresLeft = open.filter((row) => !row.blocked).length;
  const tasksLeft = cards.reduce((sum, card) => sum + card.left, 0);

  // A declined checkoff is told under its chore. Every other declined change is told on the Chores tab.
  const declinedOn = (choreId) => refusals.filter(({ checkoff }) => checkoff?.choreId === choreId && checkoff.day === day);
  const declinedHere = [...open, ...done].filter((row) => declinedOn(row.chore.id).length > 0).length;
  const declinedElsewhere = isLoading ? NOTHING : refusals.filter(({ checkoff }) => checkoff?.day !== day || ![...open, ...done].some((row) => row.chore.id === checkoff.choreId));

  const goToChores = () => router.navigate('/sync/chores');
  const goToMessages = (threadId) => router.navigate({ pathname: '/sync/messages', params: threadId ? { threadId } : {} });
  const goToCalendar = () => router.navigate('/sync/calendar');
  const goToTasks = (params = {}) => router.navigate({ pathname: '/sync/tasks', params: { ...params, memberId } });

  const summaryLine = isLoading
    ? 'Loading…'
    : [
        `${counted(choresLeft, 'chore')} left`,
        currentUser && `${counted(unread.length, 'message')} unread`,
        tasksLeft > 0 && `${counted(tasksLeft, 'task')} to do`,
        feedback > 0 && `${counted(feedback, 'response')} with new feedback`,
      ].filter(Boolean).join(' · ');

  const pill = (icon, color, label, value, onPress, unit) => (
    <Pressable key={icon} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.statPill}>
      <Ionicons name={icon} size={14} color={color} />
      <Text style={styles.statValue}>{value}</Text>
      {unit ? <Text style={styles.statLabel}>{unit}</Text> : null}
    </Pressable>
  );
  const pills = [
    pill('sparkles', colors.warning, `XP: ${xp.current} of ${xp.possible}`, `${xp.current}/${xp.possible}`, goToChores, 'XP'),
    pill('checkmark-circle-outline', colors.accentChores, `${counted(choresLeft, 'chore')} left`, choresLeft, goToChores),
    currentUser && pill('chatbubble-ellipses-outline', colors.accentDashboard, `${counted(unread.length, 'unread message')}`, unread.length, () => goToMessages()),
    tasksLeft > 0 && pill('list-outline', colors.accentCalendar, `${counted(tasksLeft, 'task')} to do`, tasksLeft, () => goToTasks()),
    feedback > 0 && pill('chatbox-outline', colors.accentMore, `${counted(feedback, 'response')} with new feedback`, feedback, () => openSeries({ seriesId: feedbackSeriesId, date: day, memberId })),
  ];

  const financeChip = (
    <Pressable
      testID="dashboard-open-finance"
      accessibilityRole="button"
      accessibilityLabel={`Open finance for ${viewedName}`}
      onPress={() => router.navigate({ pathname: '/sync/finance', params: { memberId } })}
      style={[styles.financeChip, isNarrow && styles.financeChipNarrow]}
    >
      <Text style={styles.financeChipText} numberOfLines={1}>{held}</Text>
    </Pressable>
  );

  const datePicker = (
    <Pressable
      testID="dashboard-date-picker"
      accessibilityRole="button"
      accessibilityLabel={`Selected date: ${dayName(day, 'full', { today })}. Tap to change.`}
      onPress={() => setDateDropdownVisible(true)}
      style={styles.topBarRight}
    >
      <Text style={styles.topBarDate}>{dayName(day, 'short', { today })}</Text>
      <Ionicons name="chevron-down" size={14} color={colors.canvasTextMuted} />
    </Pressable>
  );

  function choreRow(row, index) {
    const { chore, completion, blocked } = row;
    const title = chore.title || 'Untitled';
    const isBusy = pendingChoreIds.has(chore.id);
    const declined = declinedOn(chore.id);
    return (
      <View key={chore.id} style={index > 0 && styles.qRowBorder}>
        <View style={styles.qRow}>
          <Pressable
            testID={`q-chore-toggle-${chore.id}`}
            accessibilityRole="button"
            accessibilityState={{ disabled: isBusy || blocked || isReadOnly, busy: isBusy }}
            accessibilityLabel={`${completion ? 'Undo' : 'Complete'} ${title}`}
            disabled={isBusy || blocked || isReadOnly}
            hitSlop={8}
            onPress={() => toggle(row)}
            style={[styles.qCheck, (isBusy || blocked || isReadOnly) && styles.qCheckLocked]}
          >
            <Ionicons
              name={completion ? 'checkmark-circle' : 'ellipse-outline'}
              size={20}
              color={isBusy || blocked ? colors.inkMuted : completion ? colors.success : colors.accentChores}
            />
          </Pressable>
          <View style={styles.qRowCopy}>
            <Text style={[styles.qRowTitle, completion && styles.qRowTitleDone]} numberOfLines={isNarrow ? 2 : 1}>{title}</Text>
            {chore.isUpForGrabs && !completion ? <Text style={styles.qRowMeta}>Up for grabs</Text> : null}
          </View>
        </View>
        {declined.length > 0 ? (
          <View style={styles.qDeclined}>
            <Declined refusals={declined} choreTitle={title} />
          </View>
        ) : null}
      </View>
    );
  }

  const taskTone = { done: colors.success, needs_review: colors.accentDashboard, blocked: colors.warning, skipped: colors.inkMuted };
  function taskRow({ task, isHeading, isSubtask }, index, seriesId) {
    const border = index > 0 && styles.qRowBorder;
    if (isHeading) {
      return (
        <View key={`heading-${task.id}`} style={[styles.qRow, border]}>
          <Ionicons name="folder-outline" size={14} color={colors.inkMuted} />
          <Text style={styles.qParentTitle} numberOfLines={1}>{task.title || 'Group'}</Text>
        </View>
      );
    }
    const tone = taskTone[task.workflowState] || colors.accentCalendar;
    const note = latestUpdate(task)?.note?.trim();
    return (
      <Pressable
        key={task.id}
        accessibilityRole="button"
        onPress={() => goToTasks({ scrollToSeriesId: seriesId, scrollToTaskId: task.id })}
        style={[styles.qRow, border, isSubtask && styles.qSubtaskIndent]}
      >
        <View style={styles.qRowCopy}>
          <View style={styles.qTaskTitleRow}>
            <Text style={[styles.qRowTitle, styles.qTaskTitleFlex]} numberOfLines={isNarrow ? 2 : 1}>{task.title || 'Untitled'}</Text>
            <View style={[styles.qStateChip, { backgroundColor: withAlpha(tone, 0.12), borderColor: withAlpha(tone, 0.3) }]}>
              <Text style={[styles.qStateText, { color: tone }]}>{taskStatusLabel(task.workflowState)}</Text>
            </View>
          </View>
          {note ? <Text style={styles.qRowMeta} numberOfLines={2}>{note}</Text> : null}
        </View>
      </Pressable>
    );
  }

  const need = cardHeights({ open: open.length, done: done.length, declined: declinedHere, cards, threads: unread.length, events: events.length });
  const places = grid && !isNarrow ? placeCards(grid, need, { open, done, cards, unread, events }) : {};
  const empty = (text) => <Text style={styles.qEmptyText}>{text}</Text>;
  const card = (key, icon, color, title, meta, onPress, body) => (
    <View key={key} testID={`today-${key}`} style={[styles.quadrantCard, places[key]]}>
      <Pressable accessibilityRole="button" onPress={onPress} style={styles.quadrantHeader}>
        <Ionicons name={icon} size={16} color={color} />
        <Text style={styles.quadrantTitle}>{title}</Text>
        {meta ? <Text style={styles.quadrantMeta}>{meta}</Text> : null}
        <Ionicons name="chevron-forward" size={14} color={colors.inkMuted} style={styles.quadrantChevron} />
      </Pressable>
      {isNarrow ? <View style={styles.quadrantBody}>{body}</View> : <ScrollView style={[styles.quadrantBody, styles.quadrantScroll]} showsVerticalScrollIndicator={false}>{body}</ScrollView>}
    </View>
  );

  const quadrants = [
    card('chores', 'checkmark-circle-outline', colors.accentChores, 'Chores', isLoading ? '' : `${choresLeft} left${done.length > 0 ? ` · ${done.length} done` : ''}`, goToChores,
      error ? empty(error.message || 'Failed to load chores')
        : isLoading ? empty('Loading…')
        : open.length + done.length === 0 ? empty(day === today ? 'No chores today' : 'No chores this day')
        : (
          <>
            {isPastForThem ? <Text style={[styles.qRowMeta, styles.qHelper]}>Only a parent can change a past day.</Text> : null}
            {open.map(choreRow)}
            {done.length > 0 ? <Text style={styles.qSectionLabel}>Finished</Text> : null}
            {done.map(choreRow)}
          </>
        )),
    card('tasks', 'list-outline', colors.accentCalendar, 'Tasks', tasksLeft > 0 ? `${tasksLeft} active` : '', () => goToTasks(),
      series.error ? empty(series.error.message || 'Failed to load tasks')
        : isLoading || series.isLoading ? empty('Loading…')
        : cards.length === 0 ? empty(day === today ? 'No tasks today' : 'No tasks this day')
        : cards.map(({ id, name, rows, left }, index) => (
          <View key={id}>
            <View style={[styles.qSeriesHeader, index > 0 && styles.qRowBorder]}>
              <Text style={styles.qSeriesName} numberOfLines={isNarrow ? 2 : 1}>{name}</Text>
              <Text style={styles.qSeriesCount}>{left} left</Text>
            </View>
            {rows.length === 0 ? <Text style={styles.qEmptyInline}>No scheduled tasks</Text> : rows.map((row, at) => taskRow(row, at, id))}
          </View>
        ))),
    card('messages', 'chatbubble-ellipses-outline', colors.accentDashboard, 'Messages', unread.length > 0 ? `${unread.length} unread` : '', () => goToMessages(),
      !currentUser ? empty('Log in to see messages')
        : unread.length === 0 ? empty('All caught up')
        : unread.map((thread, index) => (
          <Pressable key={thread.id} accessibilityRole="button" onPress={() => goToMessages(thread.id)} style={[styles.qRow, index > 0 && styles.qRowBorder]}>
            <View style={styles.qRowCopy}>
              <Text style={styles.qRowTitle} numberOfLines={1}>{thread.name}</Text>
              <Text style={styles.qRowMeta} numberOfLines={isNarrow ? 2 : 1}>{thread.preview}</Text>
            </View>
            <Ionicons name="chevron-forward" size={14} color={colors.inkMuted} />
          </Pressable>
        ))),
    card('calendar', 'calendar-outline', colors.accentCalendar, 'Calendar', events.length > 0 ? counted(events.length, 'event') : '', goToCalendar,
      calendar.error ? empty(calendar.error.message || 'Failed to load the calendar')
        : calendar.isLoading ? empty('Loading…')
        : events.length === 0 ? empty('No events coming up')
        : events.map((event, index) => (
          <Pressable key={event.key} accessibilityRole="button" onPress={goToCalendar} style={[styles.qRow, index > 0 && styles.qRowBorder]}>
            <View style={styles.qRowCopy}>
              <Text style={styles.qRowTitle} numberOfLines={isNarrow ? 2 : 1}>{event.title}</Text>
              <Text style={styles.qRowMeta}>{event.timeLabel}{event.isFamilyWide ? ' · Family' : ''}</Text>
            </View>
          </Pressable>
        ))),
  ];

  return (
    <>
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        <View style={styles.root}>
          {/* Whoever's day it is, faintly, behind it: cropped by the right and bottom edges, and faded at the other two. */}
          {photoUri ? (
            <View style={styles.bgFaceWrap} pointerEvents="none">
              <Image source={{ uri: photoUri }} style={styles.bgFaceImage} resizeMode="cover" />
              {FADES.map((fade, index) => <View key={index} style={[styles.bgFadeStrip, fade]} />)}
            </View>
          ) : null}

          <View style={styles.topBar}>
            <Pressable
              testID="dashboard-member-switcher"
              accessibilityRole="button"
              accessibilityLabel={`Viewing ${viewedName}. Tap to switch.`}
              onPress={() => setMemberDropdownVisible(true)}
              style={[styles.topBarMemberTouchable, isNarrow && styles.topBarMemberNarrow]}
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
              <Text style={styles.topBarTitle} numberOfLines={1}>{viewedMember ? `${possessive(viewedName)} Day` : 'Today'}</Text>
            </Pressable>
            {isNarrow ? null : <View style={styles.statsRow}>{pills}</View>}
            {isNarrow ? null : financeChip}
            {datePicker}
          </View>
          {isNarrow ? (
            <View style={[styles.statsRow, styles.statsRowNarrow]}>
              {pills}
              {financeChip}
            </View>
          ) : null}

          <View style={styles.summarySection}>
            <Text style={styles.summaryText}>{summaryLine}</Text>
            <SyncState />
          </View>

          <Notices messages={notices} style={styles.notices} />
          {declinedElsewhere.length > 0 ? (
            <DeclinedPointer
              inline
              label={declinedElsewhere.length === 1 ? titleOf(declinedElsewhere[0]) : `${declinedElsewhere.length} changes were declined`}
              icon="arrow-forward"
              onPress={goToChores}
            />
          ) : null}

          {isNarrow ? (
            <ScrollView style={styles.stack} contentContainerStyle={styles.stackContent} showsVerticalScrollIndicator={false}>
              <CheckingOffStrip onPick={(person) => viewMember(person.id)} />
              {quadrants}
            </ScrollView>
          ) : (
            <>
              {currentUser ? null : <View style={styles.strip}><CheckingOffStrip onPick={(person) => viewMember(person.id)} /></View>}
              <View style={styles.quadrantGrid} onLayout={(event) => setGrid(event.nativeEvent.layout)}>{grid ? quadrants : null}</View>
            </>
          )}
        </View>
      </SafeAreaView>

      <MemberPicker
        visible={memberDropdownVisible}
        heading="View someone’s day"
        members={people}
        selectedId={memberId}
        labelFor={(name) => `View ${name}'s dashboard`}
        accent={colors.accentDashboard}
        onPick={viewMember}
        onClose={() => setMemberDropdownVisible(false)}
      />
      <DayPicker
        visible={dateDropdownVisible}
        day={day}
        today={today}
        testID="dashboard-date-chip"
        labelFor={(name) => `View dashboard for ${name}`}
        accent={colors.accentDashboard}
        onPick={chooseDay}
        onClose={() => setDateDropdownVisible(false)}
      />
    </>
  );
}

/** Where each card goes on a wide screen. */
function placeCards({ width, height }, need, { open, done, cards, unread, events }) {
  const tall = planHeights(height, need);
  const upper = splitWidth(width, [...open, ...done].map((row) => row.chore.title), cards.flatMap((card) => card.rows.filter((row) => !row.isHeading).map((row) => row.task.title)));
  // The lower two have a split of their own only where they begin level with each other.
  const lower = tall.threads === tall.events ? splitWidth(width, unread.map((thread) => thread.name), events.map((event) => event.title)) : upper;
  const left = (share) => ({ position: 'absolute', left: 0, width: width * share - GAP / 2 });
  const right = (share) => ({ position: 'absolute', left: width * share + GAP / 2, width: width * (1 - share) - GAP / 2 });
  return {
    chores: { ...left(upper), top: 0, height: tall.chores },
    tasks: { ...right(upper), top: 0, height: tall.tasks },
    messages: { ...left(lower), top: tall.chores + GAP, height: tall.threads },
    calendar: { ...right(lower), top: tall.tasks + GAP, height: tall.events },
  };
}

// Strips that fade the photo out, heavier toward its top and its left edge.
const FADES = [
  { top: 0, left: 0, right: 0, height: 60, opacity: 1 },
  { top: 60, left: 0, right: 0, height: 50, opacity: 0.7 },
  { top: 110, left: 0, right: 0, height: 50, opacity: 0.4 },
  { top: 160, left: 0, right: 0, height: 60, opacity: 0.15 },
  { top: 0, left: 0, bottom: 0, width: 60, opacity: 1 },
  { top: 0, left: 60, bottom: 0, width: 50, opacity: 0.7 },
  { top: 0, left: 110, bottom: 0, width: 50, opacity: 0.4 },
  { top: 0, left: 160, bottom: 0, width: 60, opacity: 0.15 },
];

const createStyles = (colors, isDark) =>
  StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: colors.canvasStrong,
    },
    root: {
      flex: 1,
      backgroundColor: colors.canvasStrong,
    },
    bgFaceWrap: {
      position: 'absolute',
      bottom: -80,
      right: -60,
      width: '90%',
      height: '80%',
      opacity: isDark ? 0.18 : 0.15,
    },
    bgFaceImage: {
      width: '100%',
      height: '100%',
    },
    bgFadeStrip: {
      position: 'absolute',
      backgroundColor: colors.canvasStrong,
    },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      backgroundColor: 'transparent',
      gap: spacing.sm,
    },
    topBarMemberTouchable: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    topBarMemberNarrow: {
      flex: 1,
      minWidth: 0,
    },
    topBarAvatar: {
      width: 40,
      height: 40,
      borderRadius: 20,
    },
    topBarAvatarFallback: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: withAlpha(colors.canvasText, 0.12),
    },
    topBarAvatarFallbackText: {
      color: colors.canvasText,
      fontWeight: '800',
      fontSize: 14,
    },
    topBarTitle: {
      color: colors.canvasText,
      fontSize: 20,
      fontWeight: '800',
      flexShrink: 1,
    },
    financeChip: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: radii.pill,
      backgroundColor: withAlpha(colors.accentFinance, 0.12),
      borderWidth: 1,
      borderColor: withAlpha(colors.accentFinance, 0.2),
      maxWidth: 160,
    },
    financeChipNarrow: {
      maxWidth: '100%',
    },
    financeChipText: {
      color: colors.canvasText,
      fontSize: 13,
      fontWeight: '700',
    },
    topBarRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: radii.pill,
      backgroundColor: withAlpha(colors.canvasText, 0.06),
    },
    topBarDate: {
      color: colors.canvasTextMuted,
      fontSize: 13,
      fontWeight: '700',
    },
    summarySection: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.sm,
      backgroundColor: 'transparent',
    },
    summaryText: {
      flexShrink: 1,
      color: colors.canvasTextMuted,
      fontSize: 13,
      lineHeight: 18,
    },
    statsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: spacing.xs,
      flex: 1,
    },
    statsRowNarrow: {
      flex: 0,
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.sm,
    },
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
    statValue: {
      color: colors.canvasText,
      fontSize: 14,
      fontWeight: '800',
    },
    statLabel: {
      color: colors.canvasTextMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    notices: {
      marginHorizontal: spacing.sm,
      marginBottom: spacing.sm,
    },
    strip: {
      marginHorizontal: spacing.sm,
    },
    stack: {
      flex: 1,
    },
    stackContent: {
      gap: spacing.sm,
      paddingHorizontal: spacing.sm,
      paddingBottom: spacing.lg,
    },
    // Its cards are placed by its size, so the room around it is outside it.
    quadrantGrid: {
      flex: 1,
      margin: spacing.sm,
    },
    quadrantCard: {
      backgroundColor: withAlpha(colors.panel, isDark ? 0.85 : 0.92),
      borderRadius: radii.lg,
      borderWidth: isDark ? 1 : 0,
      borderColor: isDark ? colors.line : 'transparent',
      overflow: 'hidden',
      ...(isDark ? {} : shadows.card),
    },
    quadrantHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: colors.line,
    },
    quadrantTitle: {
      color: colors.ink,
      fontSize: 15,
      fontWeight: '800',
    },
    quadrantMeta: {
      color: colors.inkMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    quadrantChevron: {
      marginLeft: 'auto',
    },
    quadrantBody: {
      paddingHorizontal: spacing.md,
    },
    quadrantScroll: {
      flex: 1,
    },
    qRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: 10,
    },
    qRowBorder: {
      borderTopWidth: 1,
      borderTopColor: colors.line,
    },
    qRowCopy: {
      flex: 1,
      minWidth: 0,
      gap: 2,
    },
    qRowTitle: {
      color: colors.ink,
      fontSize: 14,
      fontWeight: '700',
    },
    qRowTitleDone: {
      color: colors.inkMuted,
      textDecorationLine: 'line-through',
    },
    qRowMeta: {
      color: colors.inkMuted,
      fontSize: 12,
      lineHeight: 16,
    },
    qEmptyText: {
      color: colors.inkMuted,
      fontSize: 13,
      paddingVertical: spacing.md,
      textAlign: 'center',
    },
    qEmptyInline: {
      color: colors.inkMuted,
      fontSize: 12,
      paddingVertical: 6,
      paddingHorizontal: spacing.sm,
    },
    qHelper: {
      paddingTop: spacing.sm,
    },
    qDeclined: {
      paddingBottom: 10,
    },
    qSectionLabel: {
      color: colors.inkMuted,
      fontSize: 11,
      fontWeight: '800',
      textTransform: 'uppercase',
      letterSpacing: 0.6,
      marginTop: spacing.sm,
      marginBottom: 2,
    },
    qCheck: {
      width: 28,
      height: 28,
      alignItems: 'center',
      justifyContent: 'center',
    },
    qCheckLocked: {
      opacity: 0.5,
    },
    qSeriesHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 8,
      gap: spacing.xs,
    },
    qSeriesName: {
      color: colors.ink,
      fontSize: 13,
      fontWeight: '800',
      flex: 1,
    },
    qSeriesCount: {
      color: colors.inkMuted,
      fontSize: 11,
      fontWeight: '700',
    },
    qParentTitle: {
      color: colors.inkMuted,
      fontSize: 13,
      fontWeight: '700',
      fontStyle: 'italic',
      flex: 1,
    },
    qSubtaskIndent: {
      paddingLeft: 20,
    },
    qTaskTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    qTaskTitleFlex: {
      flex: 1,
      minWidth: 0,
    },
    qStateChip: {
      flexShrink: 0,
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: radii.pill,
      borderWidth: 1,
    },
    qStateText: {
      fontSize: 9,
      textTransform: 'uppercase',
      letterSpacing: 0.4,
      fontWeight: '800',
    },
  });
