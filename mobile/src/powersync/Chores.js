import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { AvatarPhotoImage } from '../components/AvatarPhotoImage';
import {
  assigneesOn,
  choresInRoutines,
  dayName,
  dayToDate,
  declinedThing,
  familyDay,
  isDoneBy,
  isHiddenFromDayList,
  momentName,
  sortForDay,
  summarizeRoutinesForDay,
  updateFamilyMember,
  useChoreBoard,
  useChoreSeries,
  useRefusals,
  useWorkAheadSeries,
  xpForDay,
} from '../lib/data';
import { useAppTheme } from '../theme/ThemeProvider';
import { radii, spacing, withAlpha } from '../theme/tokens';
import { CheckingOffStrip } from './CheckingOff';
import { standingOf, useCheckoff } from './checkoff';
import { Declined, DeclinedPointer, useDeclinedWords } from './Declined';
import { createInitials, memberName } from './names';
import { Notices } from './Notices';
import { createSheetStyles, DayPicker, MemberPicker } from './Pickers';
import { useSession } from './session';
import { SkippedChores } from './SkippedChores';
import { SyncState } from './SyncState';
import { PullForward } from './tasks/PullForward';
import { useFamilyDay, useNow, useShownDay } from './time';
import { membersToView, useViewedMember } from './viewed';

// The old Chores tab, with its reads and writes on PowerSync.

function formatPossessive(name) {
  if (!name) return 'Chores';
  return name.endsWith('s') ? `${name}' chores` : `${name}'s chores`;
}

const NOTHING = [];

export function Chores() {
  const { colors, themeName } = useAppTheme();
  const isDark = themeName === 'dark';
  // A name, the day's numbers and the date need more than a phone's width, so there they take two rows.
  const isNarrow = useWindowDimensions().width < 720;
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const { family, member: currentUser } = useSession();
  const familyDayState = useFamilyDay();
  const { today, schedule, timeZone } = familyDayState;
  const [day, chooseDay] = useShownDay(today);
  const now = useNow(60000);
  const [viewedMember, viewMember] = useViewedMember();
  const [memberDropdownVisible, setMemberDropdownVisible] = useState(false);
  const [dateDropdownVisible, setDateDropdownVisible] = useState(false);
  const [viewSettingsVisible, setViewSettingsVisible] = useState(false);
  const [isMarkingVisibleDone, setIsMarkingVisibleDone] = useState(false);

  const board = useChoreBoard(day);
  const { data: choreSeries } = useChoreSeries();
  const { data: workAhead } = useWorkAheadSeries();
  const error = board.error || familyDayState.error;
  // Until the day just chosen has been read, the board is still the last one's.
  const isLoading = !error && (board.isLoading || board.data.day !== day || familyDayState.isLoading);
  const { chores, completions, routines, markers } = isLoading ? { chores: NOTHING, completions: NOTHING, routines: NOTHING, markers: NOTHING } : board.data;

  const date = useMemo(() => dayToDate(day), [day]);
  const nameOf = (memberId) => memberName(family, memberId);

  const viewedMemberId = viewedMember?.id || '';
  const viewedMemberName = viewedMember ? nameOf(viewedMemberId) : 'Family member';

  const listedMembers = useMemo(() => membersToView(family, chores, date, viewedMemberId), [chores, date, family, viewedMemberId]);
  const { isPastForThem, isReadOnly, markAllDone, notices, pendingChoreIds, toggle } = useCheckoff({
    day,
    today,
    memberId: viewedMemberId,
    onAsk: () => viewMember(viewedMemberId),
  });

  const viewedXp = useMemo(
    () => xpForDay(chores, completions, [viewedMemberId], date)[viewedMemberId] || { current: 0, possible: 0 },
    [chores, completions, date, viewedMemberId]
  );

  const visibleChores = useMemo(() => {
    // A step folded into its routine is shown by the routine's row, not by itself.
    const inRoutines = choresInRoutines(routines);
    const due = chores.filter((chore) => !isHiddenFromDayList(chore, inRoutines) && assigneesOn(chore, date).includes(viewedMemberId));
    const context = { date, now: new Date(now), markers, chores, completions, schedule };
    return sortForDay(due, context, (chore) => isDoneBy(chore, completions, day, [viewedMemberId])).map(({ chore, timing }) => ({
      timing,
      ...standingOf(chore, completions, viewedMemberId),
    }));
  }, [chores, completions, date, day, markers, now, routines, schedule, viewedMemberId]);

  // One row per routine with steps due, carrying its own XP so the totals in
  // the header still visibly add up when its steps are folded away.
  const routineRows = useMemo(
    () => (viewedMemberId ? summarizeRoutinesForDay(routines, chores, completions, family, date, viewedMemberId) : []),
    [chores, completions, date, family, routines, viewedMemberId]
  );

  // A declined change is told on the card of the chore it was to. Where that card is on another day or in someone else's
  // list, `showsFor` is whose to open. Without a card anywhere, it is told above the list, by the chore's name if known.
  const { data: refusals } = useRefusals();
  const { titleOf, reasonOf } = useDeclinedWords();
  const declined = useMemo(() => {
    const found = { onCards: new Map(), elsewhere: [], cardless: [] };
    if (isLoading) return found;
    const inRoutines = choresInRoutines(routines);
    const shown = new Set(visibleChores.map((row) => row.chore.id));
    for (const refusal of refusals) {
      const { choreId, day: dueOn } = refusal.checkoff || {};
      const chore = choreId ? chores.find((candidate) => candidate.id === choreId) : null;
      const people = chore && !isHiddenFromDayList(chore, inRoutines) ? assigneesOn(chore, dayToDate(dueOn)) : [];
      if (dueOn === day && shown.has(choreId)) found.onCards.set(choreId, [...(found.onCards.get(choreId) || []), refusal]);
      else if (people.length > 0) found.elsewhere.push({ refusal, chore, showsFor: [refusal.familyMemberId, viewedMemberId].find((id) => people.includes(id)) || people[0] });
      else found.cardless.push(refusal);
    }
    return found;
  }, [chores, day, isLoading, refusals, routines, viewedMemberId, visibleChores]);

  // Which of those messages are scrolled out of sight, and which way.
  const listRef = useRef(null);
  const scrollRef = useRef(null);
  const scrolledTo = useRef(0);
  const messageNodes = useRef(new Map());
  const goingTo = useRef(null);
  const [outOfSight, setOutOfSight] = useState({});
  function lookForMessages() {
    listRef.current?.measureInWindow((_x, top, _width, height) => {
      messageNodes.current.forEach((node, choreId) => node.measureInWindow((_left, y, _w, tall) => {
        const where = y < top ? 'up' : y + tall > top + height ? 'down' : null;
        setOutOfSight((previous) => ((previous[choreId] || null) === where ? previous : { ...previous, [choreId]: where }));
      }));
    });
  }
  /** Brings a message into view, far enough down that the chore it is about shows above it. */
  function scrollToMessage(choreId) {
    listRef.current?.measureInWindow((_x, top, _width, height) => {
      messageNodes.current.get(choreId)?.measureInWindow((_left, y) => {
        scrollRef.current?.scrollTo({ y: Math.max(0, scrolledTo.current + y - top - height / 2), animated: true });
      });
    });
  }
  function handleMessageLayout(choreId) {
    if (goingTo.current === choreId) {
      goingTo.current = null;
      requestAnimationFrame(() => scrollToMessage(choreId));
    }
    lookForMessages();
  }
  useEffect(() => {
    if (declined.onCards.size === 0) return undefined;
    const frame = requestAnimationFrame(lookForMessages);
    return () => cancelAnimationFrame(frame);
  }, [declined, visibleChores]);

  const hiddenOnes = Array.from(declined.onCards.keys()).filter((choreId) => outOfSight[choreId]);
  const [nextAway] = declined.elsewhere;
  const awayCount = hiddenOnes.length + declined.elsewhere.length;
  const pointer = awayCount === 0 ? null : (() => {
    const [choreId] = hiddenOnes;
    const refusal = choreId ? declined.onCards.get(choreId)[0] : nextAway.refusal;
    const chore = choreId ? chores.find((candidate) => candidate.id === choreId) : nextAway.chore;
    const onDay = refusal.checkoff.day === day ? '' : `, ${dayName(refusal.checkoff.day, 'short', { today })}`;
    return {
      label: awayCount > 1 ? `${awayCount} changes declined` : `${chore.title || 'A chore'}${onDay}: ${declinedThing(refusal)} declined`,
      icon: choreId ? `arrow-${outOfSight[choreId]}` : 'arrow-forward',
      go() {
        if (choreId) return scrollToMessage(choreId);
        goingTo.current = nextAway.chore.id;
        viewMember(nextAway.showsFor);
        chooseDay(refusal.checkoff.day);
      },
    };
  })();

  const headerTitle = formatPossessive(viewedMemberName);
  const remainingChoreCount = visibleChores.filter((row) => !row.completion && !row.blocked).length;
  const completedChoreCount = visibleChores.length - remainingChoreCount;
  const shortDay = dayName(day, 'short', { today });
  const fullDay = dayName(day, 'full', { today });
  const summaryLine = isLoading
    ? 'Loading…'
    : visibleChores.length === 0
      ? `No chores due for ${shortDay}.`
      : `${remainingChoreCount} left · ${completedChoreCount} done · ${visibleChores.length} scheduled`;

  const defaultViewSetting = true;
  const showChoreDescriptions = currentUser?.viewShowChoreDescriptions ?? defaultViewSetting;
  const showTaskDetails = currentUser?.viewShowTaskDetails ?? defaultViewSetting;

  async function toggleViewSetting(setting, value) {
    try {
      await updateFamilyMember(currentUser.id, { [setting]: value });
    } catch (problem) {
      Alert.alert('Unable to save view setting', problem?.message || 'Please try again.');
    }
  }

  const messages = [
    ...declined.cardless.map((refusal) => ({
      id: refusal.id,
      refusal,
      text: `${refusal.checkoff?.title ? `${refusal.checkoff.title}: ` : ''}${titleOf(refusal)}. ${reasonOf(refusal)}`,
    })),
    ...notices,
  ];

  async function handleMarkVisibleDonePress() {
    const targets = visibleChores.filter((row) => !row.completion && !row.blocked && !pendingChoreIds.has(row.chore.id)).map((row) => row.chore);
    if (targets.length === 0) {
      Alert.alert('Nothing to mark', 'All visible chores are already done or currently updating.');
      return;
    }
    setIsMarkingVisibleDone(true);
    await markAllDone(targets);
    setIsMarkingVisibleDone(false);
  }

  /** What the row beside the button says. */
  function completionText({ completion, blocked }) {
    if (blocked) return 'Already claimed';
    if (!completion) return 'Not done yet';
    // The time alone says when, unless it was done on another day than the one it was due.
    const doneOn = familyDay(new Date(completion.completedAt), schedule, timeZone);
    const when = doneOn === day
      ? new Date(completion.completedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
      : momentName(completion.completedAt, 'short', { today });
    const by = completion.markedBy && completion.markedBy !== completion.completedBy ? ` • Recorded by ${nameOf(completion.markedBy)}` : '';
    return `Done • ${when}${by}`;
  }

  const onThisDay = day === today ? ' today' : '';

  const stats = (
    <View style={styles.statsRow}>
      <View style={styles.statPill}>
        <Ionicons name="sparkles" size={14} color={colors.warning} />
        <Text style={styles.statValue}>
          {viewedXp.current}/{viewedXp.possible}
        </Text>
        <Text style={styles.statLabel}>XP</Text>
      </View>

      <View style={styles.statPill}>
        <Ionicons name="checkmark-circle-outline" size={14} color={colors.accentChores} />
        <Text style={styles.statValue}>{remainingChoreCount}</Text>
        <Text style={styles.statLabel}>Left</Text>
      </View>
    </View>
  );

  const datePicker = (
    <Pressable
      testID="chores-date-picker"
      accessibilityRole="button"
      accessibilityLabel={`Selected date: ${fullDay}. Tap to change.`}
      onPress={() => setDateDropdownVisible(true)}
      style={styles.topBarRight}
    >
      <Text style={styles.topBarDate}>{shortDay}</Text>
      <Ionicons name="chevron-down" size={14} color={colors.canvasTextMuted} />
    </Pressable>
  );

  return (
    <>
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        <View style={styles.root}>
          <View style={styles.topBar}>
            <Pressable
              testID="chores-member-switcher"
              accessibilityRole="button"
              accessibilityLabel={`Viewing ${viewedMemberName}. Tap to choose a family member.`}
              onPress={() => setMemberDropdownVisible(true)}
              style={[styles.topBarMemberTouchable, isNarrow && styles.topBarMemberNarrow]}
            >
              <AvatarPhotoImage
                photoUrls={viewedMember?.photoUrls}
                preferredSize="320"
                style={styles.topBarAvatar}
                fallback={
                  <View style={styles.topBarAvatarFallback}>
                    <Text style={styles.topBarAvatarFallbackText}>{createInitials(viewedMemberName)}</Text>
                  </View>
                }
              />
              <Text style={[styles.topBarTitle, isNarrow && styles.topBarTitleNarrow]} numberOfLines={1}>
                {headerTitle}
              </Text>
            </Pressable>

            {isNarrow ? null : stats}

            <Pressable
              testID="chores-countdown-button"
              accessibilityRole="button"
              accessibilityLabel="Open the countdown"
              onPress={() => router.push('/sync/countdown')}
              style={styles.headerUtilityButton}
            >
              <Ionicons name="timer-outline" size={18} color={colors.accentChores} />
            </Pressable>

            <Pressable
              testID="chores-view-settings-button"
              accessibilityRole="button"
              accessibilityLabel="Open chores view settings"
              onPress={() => setViewSettingsVisible(true)}
              style={styles.headerUtilityButton}
            >
              <Ionicons name="ellipsis-horizontal" size={18} color={colors.accentChores} />
            </Pressable>

            {isNarrow ? null : datePicker}
          </View>
          {isNarrow ? (
            <View style={styles.topBarSecondRow}>
              {stats}
              {datePicker}
            </View>
          ) : null}

          <View style={styles.summarySection}>
            <Text style={styles.summaryText}>{summaryLine}</Text>
            <SyncState />
          </View>

          <View style={styles.contentShell}>
            <View style={styles.contentGlow} />
            <Notices messages={messages} style={styles.notices} />
            <View ref={listRef} testID="chores-list" collapsable={false} style={styles.scroll} onLayout={lookForMessages}>
              <ScrollView
                ref={scrollRef}
                testID="chores-scroll"
                style={styles.scroll}
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator={false}
                onContentSizeChange={lookForMessages}
                onScroll={(event) => {
                  scrolledTo.current = event.nativeEvent.contentOffset.y;
                  lookForMessages();
                }}
                scrollEventThrottle={100}
              >
                <CheckingOffStrip onPick={(person) => viewMember(person.id)} />

                {routineRows.length > 0 ? (
                  <View style={styles.panel}>
                    <View style={styles.panelHeaderRow}>
                      <Text style={styles.panelTitle}>Routines</Text>
                      <Text style={styles.metaText}>Run from the countdown</Text>
                    </View>
                    <View style={styles.cards}>
                      {routineRows.map((routine) => {
                        const finished = routine.completed === routine.total;
                        return (
                          <Pressable
                            key={routine.id}
                            testID={`chores-routine-${routine.id}`}
                            accessibilityRole="button"
                            accessibilityLabel={`${routine.name}, ${routine.completed} of ${routine.total} done. Open the countdown.`}
                            onPress={() => router.push('/sync/countdown')}
                            style={styles.routineRow}
                          >
                            <View style={[styles.routineIcon, finished && styles.routineIconDone]}>
                              <Ionicons name={finished ? 'checkmark' : 'list'} size={18} color={colors.onAccent} />
                            </View>
                            <View style={styles.routineCopy}>
                              <Text style={styles.choreTitle} numberOfLines={isNarrow ? 2 : 1}>
                                {routine.name}
                              </Text>
                              <View style={styles.routineTrack}>
                                <View
                                  style={[
                                    styles.routineFill,
                                    finished && styles.routineFillDone,
                                    { width: `${Math.round((routine.completed / routine.total) * 100)}%` },
                                  ]}
                                />
                              </View>
                            </View>
                            <Text style={styles.routineCount}>
                              {routine.completed}/{routine.total}
                            </Text>
                            {routine.xpPossible > 0 ? (
                              <View style={[styles.tag, styles.tagXp]}>
                                <Text style={[styles.tagText, styles.tagXpText]}>
                                  XP {routine.xpEarned}/{routine.xpPossible}
                                </Text>
                              </View>
                            ) : null}
                            <Ionicons name="chevron-forward" size={16} color={colors.inkMuted} />
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                ) : null}

                <SkippedChores chores={chores} completions={completions} day={day} today={today} memberId={viewedMemberId} />

                <View style={styles.panel}>
                  <View style={styles.panelHeaderRow}>
                    <Text style={styles.panelTitle}>Due Chores</Text>
                    <View style={styles.panelHeaderActions}>
                      <Text style={styles.metaText}>
                        {isLoading ? 'Loading…' : `${visibleChores.length} scheduled • ${chores.length} total chores`}
                      </Text>
                      <Pressable
                        testID="chores-mark-visible-done-button"
                        accessibilityRole="button"
                        accessibilityLabel="Mark all visible chores done"
                        onPress={handleMarkVisibleDonePress}
                        disabled={isMarkingVisibleDone || isReadOnly || visibleChores.length === 0}
                        style={[
                          styles.markAllButton,
                          (isMarkingVisibleDone || isReadOnly || visibleChores.length === 0) && styles.markAllButtonDisabled,
                        ]}
                      >
                        <Text style={styles.markAllButtonText}>
                          {isMarkingVisibleDone ? 'Working…' : 'Mark Visible Done'}
                        </Text>
                      </Pressable>
                    </View>
                  </View>

                  {isPastForThem ? <Text style={styles.helperText}>Only a parent can change a past day.</Text> : null}

                  {error ? (
                    <Text style={styles.errorText}>{error.message || 'Failed to load chores'}</Text>
                  ) : isLoading ? (
                    <Text style={styles.emptyText}>Loading…</Text>
                  ) : visibleChores.length === 0 ? (
                    <Text style={styles.emptyText}>No chores are due for this date.</Text>
                  ) : (
                    <View style={styles.cards}>
                      {visibleChores.map((row, index) => {
                        const { chore, timing, completionsOnDate, claimedBy, completion, blocked } = row;
                        const previousTiming = index > 0 ? visibleChores[index - 1]?.timing : null;
                        const showSectionHeader = !previousTiming || previousTiming?.sectionKey !== timing?.sectionKey;
                        const isBusy = pendingChoreIds.has(chore.id);
                        const seriesIds = choreSeries.get(chore.id) || [];
                        const declinedHere = declined.onCards.get(chore.id);
                        const description = !!chore.description && showChoreDescriptions ? (
                          <Text style={styles.choreDescription}>{chore.description}</Text>
                        ) : null;

                        return (
                          <React.Fragment key={chore.id}>
                            {showSectionHeader ? (
                              <View style={[styles.sectionChip, timing?.isActiveNow && styles.sectionChipActive]}>
                                <Text style={[styles.sectionChipText, timing?.isActiveNow && styles.sectionChipTextActive]}>
                                  {timing?.sectionLabel || 'Anytime'}
                                </Text>
                              </View>
                            ) : null}
                            <View testID={`chore-card-${chore.id}`} style={styles.choreCard}>
                              <View style={[styles.choreHeaderRow, isNarrow && styles.choreHeaderNarrow]}>
                                <View style={isNarrow ? null : { flex: 1 }}>
                                  <Text style={styles.choreTitle}>{chore.title || 'Untitled chore'}</Text>
                                  {isNarrow ? null : description}
                                </View>
                                <View style={[styles.tagRow, isNarrow && styles.tagRowNarrow]}>
                                  {timing?.label && timing?.mode !== 'anytime' ? (
                                    <View style={[styles.tag, styles.tagSky]}>
                                      <Text style={[styles.tagText, styles.tagSkyText]}>{timing.label}</Text>
                                    </View>
                                  ) : null}
                                  {chore.isUpForGrabs ? (
                                    <View style={[styles.tag, styles.tagWarm]}>
                                      <Text style={[styles.tagText, styles.tagWarmText]}>Up for grabs</Text>
                                    </View>
                                  ) : null}
                                  {chore.rewardType !== 'fixed' && Number.isFinite(Number(chore.weight)) ? (
                                    <View style={[styles.tag, styles.tagXp]}>
                                      <Text style={[styles.tagText, styles.tagXpText]}>
                                        XP {Number(chore.weight) > 0 ? '+' : ''}
                                        {Number(chore.weight || 0)}
                                      </Text>
                                    </View>
                                  ) : null}
                                  {chore.rewardType === 'fixed' ? (
                                    <View style={[styles.tag, styles.tagNeutral]}>
                                      <Text style={[styles.tagText, styles.tagNeutralText]}>Fixed reward</Text>
                                    </View>
                                  ) : null}
                                  {chore.isJoint ? (
                                    <View style={[styles.tag, styles.tagNeutral]}>
                                      <Text style={[styles.tagText, styles.tagNeutralText]}>Joint</Text>
                                    </View>
                                  ) : null}
                                </View>
                                {isNarrow ? description : null}
                              </View>

                              {declinedHere ? (
                                <Declined
                                  refusals={declinedHere}
                                  choreTitle={chore.title || 'this chore'}
                                  nodeRef={(node) => {
                                    if (node) messageNodes.current.set(chore.id, node);
                                    else messageNodes.current.delete(chore.id);
                                  }}
                                  onLayout={() => handleMessageLayout(chore.id)}
                                />
                              ) : claimedBy ? (
                                <Text style={styles.helperText}>Completed{onThisDay} by {nameOf(claimedBy)}</Text>
                              ) : null}

                              {seriesIds.length > 0 ? (
                                <Pressable
                                  accessibilityRole="button"
                                  accessibilityLabel={`View tasks for ${chore.title}`}
                                  onPress={() =>
                                    router.navigate({
                                      pathname: '/sync/tasks',
                                      params: {
                                        scrollToSeriesId: seriesIds[0],
                                        memberId: viewedMemberId,
                                      },
                                    })
                                  }
                                  style={styles.taskSeriesChip}
                                >
                                  <Ionicons name="list-outline" size={14} color={colors.accentTasks} />
                                  <Text style={styles.taskSeriesChipText}>
                                    {seriesIds.length === 1 ? 'View Tasks' : `${seriesIds.length} Task Series`}
                                  </Text>
                                  <Ionicons name="chevron-forward" size={12} color={colors.accentTasks} />
                                </Pressable>
                              ) : null}

                              {day === today
                                ? workAhead
                                    .filter(({ series }) => series.choreId === chore.id && (!series.familyMemberId || series.familyMemberId === viewedMemberId))
                                    .map(({ series, tasks }) => <PullForward key={series.id} series={series} chore={chore} tasks={tasks} today={today} />)
                                : null}

                              <View style={styles.toggleRow}>
                                <View style={{ flex: 1 }}>
                                  <Text style={styles.toggleMetaSolo}>{completionText(row)}</Text>
                                </View>
                                <Pressable
                                  testID={`chore-toggle-${chore.id}-${viewedMemberId}`}
                                  accessibilityRole="button"
                                  accessibilityState={{ disabled: isBusy || blocked || isReadOnly, busy: isBusy }}
                                  accessibilityLabel={`${
                                    completion ? 'Mark not done' : 'Mark done'
                                  } for ${viewedMemberName} on ${chore.title || 'chore'}`}
                                  disabled={isBusy || blocked || isReadOnly}
                                  onPress={() => toggle(row)}
                                  style={[
                                    styles.toggleButton,
                                    completion && styles.toggleButtonDone,
                                    (blocked || (isReadOnly && !completion)) && styles.toggleButtonDisabled,
                                    isBusy && styles.toggleButtonBusy,
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.toggleButtonText,
                                      completion && styles.toggleButtonTextDone,
                                      (blocked || (isReadOnly && !completion)) && styles.toggleButtonTextDisabled,
                                    ]}
                                  >
                                    {isBusy ? '…' : completion ? 'Done' : 'Mark'}
                                  </Text>
                                </Pressable>
                              </View>

                              {completionsOnDate.length > 0 ? (
                                <Text style={styles.completionSummary}>
                                  {completionsOnDate.length} completion{completionsOnDate.length === 1 ? '' : 's'} recorded{onThisDay}
                                </Text>
                              ) : null}
                            </View>
                          </React.Fragment>
                        );
                      })}
                    </View>
                  )}
                </View>
              </ScrollView>
              {pointer ? <DeclinedPointer label={pointer.label} icon={pointer.icon} onPress={pointer.go} /> : null}
            </View>
          </View>
        </View>
      </SafeAreaView>

      <MemberPicker
        visible={memberDropdownVisible}
        heading="View someone’s chores"
        members={listedMembers}
        selectedId={viewedMemberId}
        labelFor={(name) => `View ${name}'s chores`}
        accent={colors.accentChores}
        onPick={viewMember}
        onClose={() => setMemberDropdownVisible(false)}
      />

      <DayPicker
        visible={dateDropdownVisible}
        day={day}
        today={today}
        testID="chores-date-chip"
        labelFor={(name) => `View chores for ${name}`}
        accent={colors.accentChores}
        onPick={chooseDay}
        onClose={() => setDateDropdownVisible(false)}
      />

      <Modal visible={viewSettingsVisible} transparent animationType="fade" onRequestClose={() => setViewSettingsVisible(false)}>
        <Pressable style={styles.overlay} onPress={() => setViewSettingsVisible(false)}>
          <View style={styles.sheet}>
            <Text style={styles.heading}>Chores view settings</Text>
            <Text style={styles.sheetMetaText}>{currentUser ? 'Saved per signed-in member' : 'Login required'}</Text>
            <View style={styles.viewOptionList}>
              <Pressable
                testID="chores-view-toggle-descriptions"
                accessibilityRole="switch"
                accessibilityState={{ checked: !!showChoreDescriptions, disabled: !currentUser }}
                accessibilityLabel="Toggle chore descriptions"
                disabled={!currentUser}
                onPress={() => toggleViewSetting('viewShowChoreDescriptions', !showChoreDescriptions)}
                style={[
                  styles.viewOptionRow,
                  showChoreDescriptions && styles.viewOptionRowActive,
                  !currentUser && styles.viewOptionRowDisabled,
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.viewOptionTitle}>Chore descriptions</Text>
                  <Text style={styles.viewOptionMeta}>
                    {showChoreDescriptions ? 'Showing notes under chore titles' : 'Hide descriptions for a cleaner list'}
                  </Text>
                </View>
                <View style={[styles.togglePill, showChoreDescriptions && styles.togglePillOn]}>
                  <View style={[styles.toggleKnob, showChoreDescriptions && styles.toggleKnobOn]} />
                </View>
              </Pressable>

              <Pressable
                testID="chores-view-toggle-task-details"
                accessibilityRole="switch"
                accessibilityState={{ checked: !!showTaskDetails, disabled: !currentUser }}
                accessibilityLabel="Toggle task details"
                disabled={!currentUser}
                onPress={() => toggleViewSetting('viewShowTaskDetails', !showTaskDetails)}
                style={[
                  styles.viewOptionRow,
                  showTaskDetails && styles.viewOptionRowActive,
                  !currentUser && styles.viewOptionRowDisabled,
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.viewOptionTitle}>Task details</Text>
                  <Text style={styles.viewOptionMeta}>Stored now so the next checklist pass can expand inline detail cleanly.</Text>
                </View>
                <View style={[styles.togglePill, showTaskDetails && styles.togglePillOn]}>
                  <View style={[styles.toggleKnob, showTaskDetails && styles.toggleKnobOn]} />
                </View>
              </Pressable>
            </View>
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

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
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.canvas,
    gap: spacing.sm,
  },
  topBarMemberTouchable: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minWidth: 0,
  },
  topBarMemberNarrow: {
    flex: 1,
  },
  topBarSecondRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
    backgroundColor: colors.canvas,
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
    maxWidth: 180,
  },
  topBarTitleNarrow: {
    maxWidth: '100%',
  },
  statsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.xs,
    flex: 1,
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
  headerUtilityButton: {
    width: 34,
    height: 34,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: withAlpha(colors.accentChores, 0.22),
    backgroundColor: withAlpha(colors.accentChores, 0.1),
  },
  topBarRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: withAlpha(colors.canvasText, 0.06),
    maxWidth: 170,
  },
  topBarDate: {
    color: colors.canvasTextMuted,
    fontSize: 13,
    fontWeight: '700',
    flexShrink: 1,
  },
  summarySection: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
    backgroundColor: colors.canvas,
  },
  summaryText: {
    flexShrink: 1,
    color: colors.canvasTextMuted,
    fontSize: 13,
    lineHeight: 18,
  },
  contentShell: {
    flex: 1,
    marginTop: -8,
    backgroundColor: colors.bg,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    overflow: 'hidden',
    borderTopWidth: isDark ? 1 : 0,
    borderTopColor: isDark ? colors.line : 'transparent',
  },
  contentGlow: {
    position: 'absolute',
    left: 24,
    right: 24,
    top: 0,
    height: 18,
    borderBottomLeftRadius: 18,
    borderBottomRightRadius: 18,
    backgroundColor: isDark ? withAlpha(colors.accentChores, 0.08) : withAlpha(colors.panel, 0.45),
  },
  notices: {
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
  },
  scroll: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  scrollContent: {
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xl,
  },
  panel: {
    backgroundColor: isDark ? colors.panel : colors.panelElevated,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.md,
    gap: spacing.sm,
  },
  panelHeaderRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  panelHeaderActions: {
    alignItems: 'flex-end',
    gap: spacing.xs,
  },
  panelTitle: { color: colors.ink, fontWeight: '800', fontSize: 15 },
  viewOptionList: { gap: spacing.sm },
  viewOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.sm,
    backgroundColor: isDark ? colors.surfaceMuted : colors.panelElevated,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  viewOptionRowActive: {
    borderColor: withAlpha(colors.accentChores, 0.24),
    backgroundColor: withAlpha(colors.accentChores, 0.08),
  },
  viewOptionRowDisabled: {
    opacity: 0.6,
  },
  viewOptionTitle: { color: colors.ink, fontWeight: '700' },
  viewOptionMeta: { color: colors.inkMuted, fontSize: 12, marginTop: 2 },
  togglePill: {
    width: 44,
    height: 26,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: withAlpha(colors.locked, 0.28),
    backgroundColor: withAlpha(colors.locked, 0.18),
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  togglePillOn: {
    borderColor: withAlpha(colors.accentChores, 0.24),
    backgroundColor: withAlpha(colors.accentChores, 0.1),
  },
  toggleKnob: {
    width: 20,
    height: 20,
    borderRadius: 999,
    backgroundColor: isDark ? colors.panel : colors.panelElevated,
    borderWidth: 1,
    borderColor: withAlpha(colors.locked, 0.28),
  },
  toggleKnobOn: {
    alignSelf: 'flex-end',
    borderColor: withAlpha(colors.accentChores, 0.26),
    backgroundColor: colors.panelElevated,
  },
  ...createSheetStyles(colors),
  sheetMetaText: {
    color: colors.inkMuted,
    fontSize: 12,
    marginBottom: spacing.sm,
  },
  metaText: { color: colors.inkMuted, fontSize: 12 },
  markAllButton: {
    borderWidth: 1,
    borderColor: isDark ? colors.canvasText : withAlpha(colors.accentChores, 0.24),
    borderRadius: radii.pill,
    backgroundColor: isDark ? colors.canvasText : withAlpha(colors.accentChores, 0.1),
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  markAllButtonDisabled: {
    opacity: 0.55,
  },
  markAllButtonText: {
    color: isDark ? colors.canvasStrong : colors.accentChores,
    fontWeight: '800',
    fontSize: 11,
  },
  emptyText: { color: colors.inkMuted },
  errorText: { color: colors.danger, fontWeight: '600' },
  cards: { gap: spacing.md },
  sectionChip: {
    alignSelf: 'flex-start',
    borderRadius: radii.pill,
    backgroundColor: isDark ? colors.surfaceMuted : colors.panelElevated,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: spacing.xs,
  },
  sectionChipActive: {
    backgroundColor: withAlpha(colors.success, 0.14),
  },
  sectionChipText: {
    color: colors.inkMuted,
    fontWeight: '800',
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  sectionChipTextActive: {
    color: colors.success,
  },
  routineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.panelElevated,
  },
  routineIcon: {
    width: 36,
    height: 36,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accentChores,
  },
  routineIconDone: {
    backgroundColor: colors.success,
  },
  routineCopy: {
    flex: 1,
    gap: 6,
  },
  routineTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
    backgroundColor: withAlpha(colors.inkMuted, 0.18),
  },
  routineFill: {
    height: '100%',
    borderRadius: 3,
    backgroundColor: colors.accentChores,
  },
  routineFillDone: {
    backgroundColor: colors.success,
  },
  routineCount: {
    color: colors.inkMuted,
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  choreCard: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.md,
    backgroundColor: isDark ? colors.surfaceMuted : colors.panel,
    padding: spacing.md,
    gap: spacing.sm,
  },
  choreHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  // On a phone the title, the tags and the description each have the card's whole width.
  choreHeaderNarrow: { flexDirection: 'column', alignItems: 'stretch', gap: spacing.xs },
  tagRowNarrow: { justifyContent: 'flex-start', maxWidth: '100%' },
  choreTitle: { color: colors.ink, fontWeight: '800', fontSize: 16 },
  choreDescription: { color: colors.inkMuted, marginTop: 4, lineHeight: 18 },
  tagRow: { flexDirection: 'row', gap: spacing.xs, flexWrap: 'wrap' },
  tag: {
    borderRadius: radii.pill,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: 1,
  },
  tagText: { fontSize: 11, fontWeight: '700' },
  tagWarm: { backgroundColor: withAlpha(colors.warning, 0.12), borderColor: withAlpha(colors.warning, 0.24) },
  tagWarmText: { color: colors.warning },
  tagSky: { backgroundColor: withAlpha(colors.accentChores, 0.1), borderColor: withAlpha(colors.accentChores, 0.22) },
  tagSkyText: { color: colors.accentChores },
  tagXp: { backgroundColor: withAlpha(colors.accentCalendar, 0.1), borderColor: withAlpha(colors.accentCalendar, 0.24) },
  tagXpText: { color: colors.accentCalendar },
  tagNeutral: { backgroundColor: isDark ? colors.panel : colors.panelElevated, borderColor: colors.line },
  tagNeutralText: { color: colors.inkMuted },
  helperText: { color: colors.inkMuted, fontSize: 12 },
  taskSeriesChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: withAlpha(colors.accentTasks, 0.24),
    backgroundColor: withAlpha(colors.accentTasks, 0.08),
  },
  taskSeriesChipText: {
    color: colors.accentTasks,
    fontSize: 12,
    fontWeight: '800',
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.sm,
    backgroundColor: isDark ? colors.surfaceMuted : colors.panelElevated,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  toggleMetaSolo: { color: colors.inkMuted, fontSize: 12 },
  toggleButton: {
    minWidth: 62,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: isDark ? colors.canvasText : withAlpha(colors.accentChores, 0.24),
    backgroundColor: isDark ? colors.canvasText : withAlpha(colors.accentChores, 0.08),
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  toggleButtonDone: {
    borderColor: withAlpha(colors.success, 0.26),
    backgroundColor: withAlpha(colors.success, 0.12),
  },
  toggleButtonDisabled: {
    opacity: 0.55,
    backgroundColor: withAlpha(colors.locked, 0.16),
    borderColor: withAlpha(colors.locked, 0.28),
  },
  toggleButtonBusy: { opacity: 0.7 },
  toggleButtonText: { color: isDark ? colors.canvasStrong : colors.accentChores, fontWeight: '800', fontSize: 12 },
  toggleButtonTextDone: { color: colors.success },
  toggleButtonTextDisabled: { color: colors.inkMuted },
  completionSummary: { color: colors.inkMuted, fontSize: 12, marginTop: 2 },
  });
