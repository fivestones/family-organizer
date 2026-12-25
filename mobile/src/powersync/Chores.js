import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { AvatarPhotoImage } from '../components/AvatarPhotoImage';
import {
  addDays,
  assigneesOn,
  choresInRoutines,
  completeChore,
  dayName,
  daySpanName,
  dayToDate,
  familyDay,
  firstCompletion,
  isDone,
  isDoneBy,
  isHiddenFromDayList,
  memberPeriods,
  membersOnLogin,
  momentName,
  monthDayName,
  reopenChore,
  settledOn,
  sortForDay,
  summarizeRoutinesForDay,
  updateFamilyMember,
  useChoreBoard,
  useChoreSeries,
  useRefusals,
  usePaydayVersions,
  weekdayName,
  xpForDay,
} from '../lib/data';
import { useAppTheme } from '../theme/ThemeProvider';
import { radii, shadows, spacing, withAlpha } from '../theme/tokens';
import { CheckingOffStrip, useCheckingOff } from './CheckingOff';
import { Declined, DeclinedPointer, declinedReason, declinedThing, declinedTitle } from './Declined';
import { createInitials, memberName } from './names';
import { Notices } from './Notices';
import { useSession } from './session';
import { SkippedChores } from './SkippedChores';
import { SyncState } from './SyncState';
import { useFamilyDay, useNow, useShownDay } from './time';

// The old Chores tab, with its reads and writes on PowerSync. Who may change which day, and whom a change is recorded
// for, is as on the web (components/sync/chores/ChoresTracker.tsx).

function formatPossessive(name) {
  if (!name) return 'Chores';
  return name.endsWith('s') ? `${name}' chores` : `${name}'s chores`;
}

/** Asks before doing something, and answers whether to. */
function confirm(title, message, action) {
  return new Promise((answer) => {
    Alert.alert(
      title,
      message,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => answer(false) },
        { text: action, onPress: () => answer(true) },
      ],
      { cancelable: true, onDismiss: () => answer(false) }
    );
  });
}

const NOTHING = [];

export function Chores() {
  const { colors, themeName } = useAppTheme();
  const isDark = themeName === 'dark';
  // A name, the day's numbers and the date need more than a phone's width, so there they take two rows.
  const isNarrow = useWindowDimensions().width < 720;
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const { family, frozen, marker, member: currentUser } = useSession();
  const { askWho, openHousehold } = useCheckingOff();
  const familyDayState = useFamilyDay();
  const { today, schedule, timeZone } = familyDayState;
  const [day, chooseDay] = useShownDay(today);
  const now = useNow(60000);
  const [chosenMemberId, setChosenMemberId] = useState('');
  const [memberDropdownVisible, setMemberDropdownVisible] = useState(false);
  const [dateDropdownVisible, setDateDropdownVisible] = useState(false);
  const [viewSettingsVisible, setViewSettingsVisible] = useState(false);
  const [pendingChoreIds, setPendingChoreIds] = useState(() => new Set());
  const [isMarkingVisibleDone, setIsMarkingVisibleDone] = useState(false);

  const board = useChoreBoard(day);
  const { data: choreSeries } = useChoreSeries();
  const { data: paydayVersions } = usePaydayVersions();
  const error = board.error || familyDayState.error;
  // Until the day just chosen has been read, the board is still the last one's.
  const isLoading = !error && (board.isLoading || board.data.day !== day || familyDayState.isLoading);
  const { chores, completions, routines, markers } = isLoading ? { chores: NOTHING, completions: NOTHING, routines: NOTHING, markers: NOTHING } : board.data;

  const date = useMemo(() => dayToDate(day), [day]);
  const dateStrip = useMemo(() => Array.from({ length: 7 }, (_, index) => addDays(day, index - 3)), [day]);
  const nameOf = (memberId) => memberName(family, memberId);

  const viewedMember = family.find((member) => member.id === chosenMemberId) || currentUser || marker || membersOnLogin(family)[0] || family[0] || null;
  const viewedMemberId = viewedMember?.id || '';
  const viewedMemberName = viewedMember ? nameOf(viewedMemberId) : 'Family member';

  // Whoever is on the login screen, anyone else with a chore this day, and whoever is on the screen.
  const listedMembers = useMemo(() => {
    const listed = new Set(membersOnLogin(family).map((member) => member.id)).add(viewedMemberId);
    for (const chore of chores) for (const memberId of assigneesOn(chore, date)) listed.add(memberId);
    return family.filter((member) => listed.has(member.id));
  }, [chores, date, family, viewedMemberId]);

  const viewedXp = useMemo(
    () => xpForDay(chores, completions, [viewedMemberId], date)[viewedMemberId] || { current: 0, possible: 0 },
    [chores, completions, date, viewedMemberId]
  );

  const visibleChores = useMemo(() => {
    // A step folded into its routine is shown by the routine's row, not by itself.
    const inRoutines = choresInRoutines(routines);
    const due = chores.filter((chore) => !isHiddenFromDayList(chore, inRoutines) && assigneesOn(chore, date).includes(viewedMemberId));
    const context = { date, now: new Date(now), markers, chores, completions, schedule };
    return sortForDay(due, context, (chore) => isDoneBy(chore, completions, day, [viewedMemberId])).map(({ chore, timing }) => {
      const completionsOnDate = completions.filter((entry) => entry.choreId === chore.id && isDone(entry));
      const claimedBy = chore.isUpForGrabs ? firstCompletion(completionsOnDate)?.completedBy : null;
      const completion = completionsOnDate.find((entry) => entry.completedBy === viewedMemberId) || null;
      return { chore, timing, completionsOnDate, claimedBy, completion, blocked: Boolean(claimedBy && !completion) };
    });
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
      else found.cardless.push({ refusal, chore });
    }
    return found;
  }, [chores, day, isLoading, refusals, routines, viewedMemberId, visibleChores]);

  /** Who has the chore of a declined claim, and when they did it. */
  function claimOn({ checkoff }) {
    if (!checkoff?.completedBy) return null;
    const doneAt = new Date(checkoff.completedAt);
    const isSameDay = familyDay(doneAt, schedule, timeZone) === checkoff.day;
    const time = doneAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return { name: nameOf(checkoff.completedBy), when: isSameDay ? `at ${time}` : momentName(checkoff.completedAt, 'short', { today }) };
  }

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
        setChosenMemberId(nextAway.showsFor);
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

  const isPastForThem = day < today && currentUser?.role !== 'parent';
  const isReadOnly = frozen || isPastForThem;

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

  // A change to a day that has been paid waits for the next payday, and says so where it is made.
  const [paidDay, setPaidDay] = useState(null);
  async function noticePaidDay(changed) {
    const settled = await settledOn(day).catch(() => null);
    const outcome = changed.some((chore) => chore.weight || chore.rewardType === 'fixed') ? settled?.get(viewedMemberId) : null;
    setPaidDay(outcome ? { day, outcome } : null);
  }
  const messages = [
    ...declined.cardless.map(({ refusal, chore }) => ({
      id: refusal.id,
      refusal,
      text: `${chore?.title ? `${chore.title}: ${declinedTitle(refusal).replace(/^./, (first) => first.toLowerCase())}` : declinedTitle(refusal)}. ${declinedReason(refusal, claimOn(refusal))}`,
    })),
    frozen && 'Changes are paused on the family server.',
    paidDay?.day === day &&
      (paidDay.outcome === 'paid'
        ? `${fullDay} is already paid. This will show as a correction at the next payday.`
        : `The allowance for ${fullDay} was skipped. This will only be paid if a parent opens that period again.`),
  ].filter(Boolean);

  /**
   * Who is checking something off on the day in view, or `null`. With nobody logged in, today's chores need only a name
   * and any other day's need whoever it is to log in.
   */
  async function whoChecksOff(title, ownerId) {
    if (!currentUser && day !== today) {
      if (await confirm('Login required', 'Log in to check off chores for another day.', 'Log in')) openHousehold();
      return null;
    }
    // Whoever is picked, the list stays whose it was.
    setChosenMemberId(viewedMemberId);
    return askWho({ title, ownerId });
  }

  /** Where the credit goes for a chore marked before its day. */
  function creditFor(memberId) {
    const period = memberPeriods(memberId, paydayVersions, [], day, day)[0];
    return period
      ? `Credit goes to the allowance period ${daySpanName(period.periodStart, period.periodEnd, 'full', { today })}.`
      : `Credit goes to ${fullDay}. No payday covers this date yet.`;
  }

  /** Marks one chore done or not done for whoever is in view. */
  async function saveCompletion(chore, done, who) {
    const input = { choreId: chore.id, memberId: viewedMemberId, day, markedBy: who.id };
    const change = done ? await completeChore({ ...input, earlyFor: day > today ? day : undefined }) : await reopenChore(input);
    if (change.status === 'claimed') {
      Alert.alert('Already completed', `${chore.title || 'This chore'} was already completed by ${nameOf(change.claimedBy)}.`);
    }
  }

  async function handleToggleCompletion({ chore, completion }) {
    setPendingChoreIds((previous) => new Set(previous).add(chore.id));
    try {
      const title = chore.title || 'This chore';
      const who = await whoChecksOff(title, chore.isUpForGrabs ? null : viewedMemberId);
      if (!who) return;
      if (!completion && day > today) {
        const about = [`${title} · ${viewedMemberName} · Due ${fullDay}`, who.id !== viewedMemberId && `Recorded by ${nameOf(who.id)} for ${viewedMemberName}`, creditFor(viewedMemberId)];
        if (!(await confirm('Mark ahead of schedule?', about.filter(Boolean).join('\n\n'), 'Mark early'))) return;
      }
      await saveCompletion(chore, !completion, who);
      await noticePaidDay([chore]);
    } catch (problem) {
      Alert.alert('Unable to update chore', problem?.message || 'Please try again.');
    } finally {
      setPendingChoreIds((previous) => {
        const next = new Set(previous);
        next.delete(chore.id);
        return next;
      });
    }
  }

  async function handleMarkVisibleDonePress() {
    const targets = visibleChores.filter((row) => !row.completion && !row.blocked && !pendingChoreIds.has(row.chore.id)).map((row) => row.chore);
    if (targets.length === 0) {
      Alert.alert('Nothing to mark', 'All visible chores are already done or currently updating.');
      return;
    }

    const count = `${targets.length} visible chore${targets.length === 1 ? '' : 's'}`;
    setIsMarkingVisibleDone(true);
    try {
      const who = await whoChecksOff(count, viewedMemberId);
      if (!who) return;
      const about = [`This will mark ${count} complete for ${fullDay}.`, day > today && creditFor(viewedMemberId)];
      if (!(await confirm('Mark visible chores done?', about.filter(Boolean).join('\n\n'), 'Mark Done'))) return;
      for (const chore of targets) await saveCompletion(chore, true, who);
      await noticePaidDay(targets);
    } catch (problem) {
      Alert.alert('Unable to update chore', problem?.message || 'Please try again.');
    } finally {
      setIsMarkingVisibleDone(false);
    }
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
                <CheckingOffStrip onPick={(person) => setChosenMemberId(person.id)} />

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
                                  claim={claimOn(declinedHere[0])}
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
                                  onPress={() => handleToggleCompletion(row)}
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

      <Modal visible={memberDropdownVisible} transparent animationType="fade" onRequestClose={() => setMemberDropdownVisible(false)}>
        <Pressable style={styles.dropdownOverlay} onPress={() => setMemberDropdownVisible(false)}>
          <View style={styles.dropdownSheet}>
            <Text style={styles.dropdownHeading}>View someone&apos;s chores</Text>
            <ScrollView style={styles.dropdownMembers}>
              {listedMembers.map((member) => {
                const selected = member.id === viewedMemberId;
                const name = nameOf(member.id);
                return (
                  <Pressable
                    key={`chores-member-pick-${member.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={`View ${name}'s chores`}
                    onPress={() => {
                      setChosenMemberId(member.id);
                      setMemberDropdownVisible(false);
                    }}
                    style={[styles.dropdownMemberRow, selected && styles.dropdownMemberRowSelected]}
                  >
                    <AvatarPhotoImage
                      photoUrls={member.photoUrls}
                      preferredSize="64"
                      style={styles.dropdownMemberAvatar}
                      fallback={
                        <View style={styles.dropdownMemberAvatarFallback}>
                          <Text style={styles.dropdownMemberAvatarFallbackText}>{createInitials(name)}</Text>
                        </View>
                      }
                    />
                    <Text style={[styles.dropdownMemberName, selected && styles.dropdownMemberNameSelected]}>
                      {name}
                    </Text>
                    {selected ? <Ionicons name="checkmark-circle" size={18} color={colors.accentChores} /> : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>

      <Modal visible={dateDropdownVisible} transparent animationType="fade" onRequestClose={() => setDateDropdownVisible(false)}>
        <Pressable style={styles.dropdownOverlay} onPress={() => setDateDropdownVisible(false)}>
          <View style={[styles.dropdownSheet, styles.dropdownSheetDate]}>
            <Text style={styles.dropdownHeading}>Choose a date</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dateCarouselContent}>
              {dateStrip.map((dateKey) => {
                const isSelected = dateKey === day;
                const isToday = dateKey === today;
                return (
                  <Pressable
                    key={dateKey}
                    testID={`chores-date-chip-${dateKey}`}
                    accessibilityRole="button"
                    accessibilityLabel={`View chores for ${dayName(dateKey, 'full', { today })}`}
                    style={[styles.dateCarouselPill, isSelected && styles.dateCarouselPillSelected]}
                    onPress={() => {
                      chooseDay(dateKey);
                      setDateDropdownVisible(false);
                    }}
                  >
                    <Text style={[styles.dateCarouselDay, isSelected && styles.dateCarouselTextSelected]}>
                      {weekdayName(dateKey, 'short')}
                    </Text>
                    <Text style={[styles.dateCarouselDate, isSelected && styles.dateCarouselTextSelected]}>
                      {monthDayName(dateKey)}
                    </Text>
                    {!isSelected && isToday ? <View style={styles.dateCarouselTodayDot} /> : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>

      <Modal visible={viewSettingsVisible} transparent animationType="fade" onRequestClose={() => setViewSettingsVisible(false)}>
        <Pressable style={styles.dropdownOverlay} onPress={() => setViewSettingsVisible(false)}>
          <View style={styles.dropdownSheet}>
            <Text style={styles.dropdownHeading}>Chores view settings</Text>
            <Text style={styles.dropdownMetaText}>{currentUser ? 'Saved per signed-in member' : 'Login required'}</Text>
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
  dropdownOverlay: {
    flex: 1,
    backgroundColor: withAlpha(colors.canvasStrong, 0.48),
    justifyContent: 'flex-start',
    paddingTop: 100,
    paddingBottom: spacing.xl,
    paddingHorizontal: spacing.lg,
  },
  dropdownSheet: {
    flexShrink: 1,
    backgroundColor: colors.panel,
    borderRadius: 20,
    padding: spacing.md,
    gap: spacing.xs,
    ...shadows.float,
  },
  dropdownSheetDate: {
    paddingBottom: spacing.md,
  },
  dropdownHeading: {
    color: colors.inkMuted,
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: spacing.xs,
  },
  dropdownMetaText: {
    color: colors.inkMuted,
    fontSize: 12,
    marginBottom: spacing.sm,
  },
  dropdownMembers: {
    flexGrow: 0,
    flexShrink: 1,
  },
  dropdownMemberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: 10,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.md,
  },
  dropdownMemberRowSelected: {
    backgroundColor: withAlpha(colors.accentChores, 0.08),
  },
  dropdownMemberAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
  },
  dropdownMemberAvatarFallback: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: withAlpha(colors.canvasText, 0.1),
  },
  dropdownMemberAvatarFallbackText: {
    color: colors.canvasText,
    fontWeight: '800',
    fontSize: 12,
  },
  dropdownMemberName: {
    flex: 1,
    color: colors.ink,
    fontSize: 15,
    fontWeight: '700',
  },
  dropdownMemberNameSelected: {
    color: colors.accentChores,
  },
  dateCarouselContent: {
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  dateCarouselPill: {
    minWidth: 76,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 18,
    backgroundColor: withAlpha(colors.canvasText, 0.06),
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  dateCarouselPillSelected: {
    backgroundColor: isDark ? colors.canvasText : colors.accentChores,
    borderColor: isDark ? colors.canvasText : colors.accentChores,
  },
  dateCarouselDay: {
    color: colors.inkMuted,
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    fontWeight: '800',
  },
  dateCarouselDate: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '800',
    marginTop: 2,
  },
  dateCarouselTextSelected: {
    color: isDark ? colors.canvasStrong : colors.onAccent,
  },
  dateCarouselTodayDot: {
    position: 'absolute',
    bottom: 6,
    width: 5,
    height: 5,
    borderRadius: radii.pill,
    backgroundColor: colors.accentChores,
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
