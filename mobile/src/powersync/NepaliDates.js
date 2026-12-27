import React, { useMemo, useRef, useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { confirmNepaliCorrections, correctionNotice, correctionsToShow, leaveNepaliCorrections, leavingIt, useCorrectionsInWords } from '../lib/data';
import { NoticeBar, UnderBars } from '../components/NoticeBar';
import { useAppTheme } from '../theme/ThemeProvider';
import { radii, spacing, withAlpha } from '../theme/tokens';
import { ModalSheet } from './calendar/ModalSheet';
import { memberName } from './names';
import { useSession } from './session';
import { ANY_WAY_UP } from './turning';

// Word of a corrected Nepali calendar. Every parent has it over whichever page is open until one of them confirms, or
// until they leave that to another.

/** What was corrected, in words, the latest first. For a parent; anyone else is sent none. */
const useCorrections = () => useCorrectionsInWords({ enabled: useSession().member?.role === 'parent' });

/** The app, under word of what nobody has confirmed. */
export function NepaliDatesNotice({ children }) {
  const { family, member, frozen } = useSession();
  const unconfirmed = correctionsToShow(useCorrections(), member?.id ?? '', family);
  const [isOpen, setIsOpen] = useState(false);
  // Once confirmed there are none, while the sheet that showed them is still on its way out.
  const shown = useRef([]);
  if (unconfirmed.length > 0) shown.current = unconfirmed;
  return (
    <>
      <UnderBars
        bars={unconfirmed.length > 0 ? <NoticeBar testID="nepali-dates-notice" icon="calendar" text={correctionNotice(unconfirmed)} button={{ label: 'See changes', onPress: () => setIsOpen(true) }} /> : null}
      >
        {children}
      </UnderBars>
      <Changes corrections={shown.current} visible={isOpen && unconfirmed.length > 0} isPaused={frozen} onClose={() => setIsOpen(false)} />
    </>
  );
}

/** A line in the calendar's settings, for a parent to look back at what was corrected last. */
export function LastCorrection({ style }) {
  const { family, member, frozen } = useSession();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [last] = useCorrections();
  const [isOpen, setIsOpen] = useState(false);
  if (!last) return null;
  const { leftTo } = leavingIt([last], member?.id ?? '', family);
  const seen = !last.isConfirmed ? (leftTo ? `Left to ${leftTo}` : 'Not confirmed yet') : last.confirmedBy ? `Confirmed by ${memberName(family, last.confirmedBy)}` : 'Confirmed';
  return (
    <>
      <Pressable style={[style, styles.last]} onPress={() => setIsOpen(true)} accessibilityRole="button">
        <View style={styles.flex}>
          <Text style={styles.eventTitle}>Corrected dates for {last.years}</Text>
          <Text style={styles.small}>{last.foundOn} · {seen}</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.inkMuted} />
      </Pressable>
      <Changes corrections={[last]} visible={isOpen} isPaused={frozen} onClose={() => setIsOpen(false)} />
    </>
  );
}

/** What changed, with the buttons that say it has been seen: for every parent, or for this one alone. */
function Changes({ corrections, visible, isPaused, onClose }) {
  const { family, member } = useSession();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [saving, setSaving] = useState(false);
  const [showsStayed, setShowsStayed] = useState(false);
  const unconfirmed = corrections.filter((correction) => !correction.isConfirmed);

  const { to, leftToYou } = leavingIt(unconfirmed, member?.id ?? '', family);

  async function answer(save) {
    setSaving(true);
    try {
      await save(unconfirmed.map(({ id }) => id));
      onClose();
    } catch (error) {
      Alert.alert('Could not save', error?.message || 'Please try again.');
    } finally {
      setSaving(false);
    }
  }

  const isLocked = saving || isPaused;
  const change = (now, was) => (
    <View style={styles.change}>
      <Text style={styles.now}>{now}</Text>
      <Text style={styles.was}>{now === was ? 'the same day' : `was ${was}`}</Text>
    </View>
  );
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} presentationStyle="overFullScreen" supportedOrientations={ANY_WAY_UP}>
      <ModalSheet
        testID="nepali-dates"
        onClose={onClose}
        header={
          <View style={styles.header}>
            <Text style={styles.title} accessibilityRole="header">Nepali dates corrected</Text>
            <Pressable style={styles.close} onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close">
              <Ionicons name="close" size={20} color={colors.inkMuted} />
            </Pressable>
          </View>
        }
        footer={
          unconfirmed.length > 0 ? (
            <View style={styles.footer}>
              {leftToYou ? <Text style={[styles.leftToYou, styles.centered]}>{leftToYou}</Text> : null}
              <Text style={[styles.small, styles.centered]}>
                {isPaused ? 'Changes are paused on the family server.' : `Confirming takes this notice away for every parent.${to ? ` Leaving it to ${to} takes it away for you alone.` : ''}`}
              </Text>
              <Pressable style={[styles.confirm, isLocked && styles.locked]} disabled={isLocked} onPress={() => answer(confirmNepaliCorrections)} accessibilityRole="button" accessibilityState={{ disabled: isLocked }}>
                <Text style={styles.confirmText}>{saving ? 'Saving…' : 'Confirm'}</Text>
              </Pressable>
              {to ? (
                <Pressable style={styles.leave} disabled={isLocked} onPress={() => answer(leaveNepaliCorrections)} accessibilityRole="button" accessibilityState={{ disabled: isLocked }}>
                  <Text style={[styles.leaveText, isLocked && styles.lockedText]}>Leave it to {to}</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null
        }
      >
        {corrections.map((correction) => (
          <View key={correction.id} style={styles.correction}>
            <Text style={styles.body}>
              {correction.because}
              {correction.canChange ? ` ${correction.canChange}` : ''}
            </Text>
            {correction.isConfirmed ? <Text style={styles.small}>{correction.foundOn} · {correction.confirmedBy ? `Confirmed by ${memberName(family, correction.confirmedBy)}` : 'Confirmed'}</Text> : null}

            <Text style={styles.heading}>{correction.moved.length > 0 ? 'Events that moved' : 'No events moved'}</Text>
            {correction.moved.length > 0 ? (
              <View style={styles.card}>
                {correction.moved.map(({ itemId, title, dates }, index) => (
                  <View key={itemId} style={[styles.row, index > 0 && styles.next]}>
                    <Text style={styles.eventTitle}>{title}</Text>
                    {dates.map((date) => (
                      <React.Fragment key={date.key}>
                        <View style={styles.date}>
                          <Text style={styles.nepali}>{date.nepali}</Text>
                          {change(date.now, date.was)}
                        </View>
                        {date.otherMonth ? (
                          <View style={styles.otherMonth} testID="nepali-other-month">
                            <Ionicons name="alert-circle" size={18} color={colors.warning} />
                            <View style={styles.flex}>
                              <Text style={styles.otherMonthTitle}>Now in another month: {date.otherMonth.now}</Text>
                              <Text style={styles.otherMonthWhy}>{date.otherMonth.why}</Text>
                            </View>
                          </View>
                        ) : null}
                      </React.Fragment>
                    ))}
                  </View>
                ))}
              </View>
            ) : (
              <Text style={styles.small}>Only events that keep to a Nepali date move.</Text>
            )}

            {correction.stayed.length > 0 ? (
              <>
                <Pressable style={styles.fold} onPress={() => setShowsStayed((shows) => !shows)} accessibilityRole="button" accessibilityState={{ expanded: showsStayed }}>
                  <Text style={[styles.heading, styles.flex]}>
                    {correction.stayed.length === 1 ? '1 event stays where it is' : `${correction.stayed.length} events stay where they are`}
                  </Text>
                  <Ionicons name={showsStayed ? 'chevron-up' : 'chevron-down'} size={18} color={colors.inkMuted} />
                </Pressable>
                <Text style={styles.small}>They keep to their Gregorian date, which has another Nepali one now.</Text>
                {showsStayed ? (
                  <View style={styles.card}>
                    {correction.stayed.map(({ key, title, on, was, now }, index) => (
                      <View key={key} style={[styles.row, index > 0 && styles.next]}>
                        <Text style={styles.eventTitle}>{title}</Text>
                        <View style={styles.date}>
                          <Text style={styles.on}>{on}</Text>
                          {change(now, was)}
                        </View>
                      </View>
                    ))}
                  </View>
                ) : null}
              </>
            ) : null}

            {correction.months.length > 0 ? (
              <>
                <Text style={styles.heading}>Months that begin on another day</Text>
                <View style={styles.card}>
                  {correction.months.map(({ key, name, was, now }, index) => (
                    <View key={key} style={[styles.row, styles.date, index > 0 && styles.next]}>
                      <Text style={styles.nepali}>{name}</Text>
                      {change(now, was)}
                    </View>
                  ))}
                </View>
              </>
            ) : null}
          </View>
        ))}
      </ModalSheet>
    </Modal>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
    flex: { flex: 1 },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    title: { flex: 1, color: colors.ink, fontSize: 20, lineHeight: 26, fontWeight: '800' },
    close: { padding: 6, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.panelElevated },
    correction: { gap: spacing.sm },
    body: { color: colors.ink, fontSize: 15, lineHeight: 21 },
    heading: { color: colors.ink, fontSize: 16, lineHeight: 21, fontWeight: '800', marginTop: spacing.sm },
    small: { color: colors.inkMuted, fontSize: 13, lineHeight: 18 },
    centered: { textAlign: 'center' },
    fold: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    card: { borderWidth: 1, borderColor: colors.line, borderRadius: radii.md, backgroundColor: colors.panelElevated, paddingHorizontal: spacing.md },
    row: { paddingVertical: spacing.sm, gap: 4 },
    next: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
    eventTitle: { color: colors.ink, fontSize: 15, lineHeight: 20, fontWeight: '700' },
    date: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
    nepali: { flexShrink: 1, color: colors.accentCalendar, fontSize: 14, lineHeight: 20, fontWeight: '700' },
    otherMonth: { flexDirection: 'row', gap: spacing.sm, marginTop: 4, padding: spacing.sm, borderRadius: radii.sm, backgroundColor: withAlpha(colors.warning, 0.14) },
    otherMonthTitle: { color: colors.ink, fontSize: 14, lineHeight: 19, fontWeight: '700' },
    otherMonthWhy: { color: colors.ink, fontSize: 13, lineHeight: 18 },
    on: { flexShrink: 1, color: colors.inkMuted, fontSize: 14, lineHeight: 20 },
    change: { flexShrink: 1, alignItems: 'flex-end' },
    now: { color: colors.ink, fontSize: 14, lineHeight: 19, fontWeight: '700' },
    was: { color: colors.inkMuted, fontSize: 12, lineHeight: 16 },
    footer: { gap: spacing.sm },
    confirm: { alignItems: 'center', justifyContent: 'center', minHeight: 48, borderRadius: 12, backgroundColor: colors.accentCalendar },
    confirmText: { color: colors.onAccent, fontSize: 16, fontWeight: '800' },
    leftToYou: { color: colors.ink, fontSize: 14, lineHeight: 19, fontWeight: '700' },
    leave: { alignItems: 'center', justifyContent: 'center', minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: withAlpha(colors.accentCalendar, 0.4), backgroundColor: colors.panelElevated },
    leaveText: { color: colors.accentCalendar, fontSize: 16, fontWeight: '700' },
    lockedText: { color: colors.inkMuted },
    locked: { backgroundColor: withAlpha(colors.locked, 0.72) },
    last: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  });
