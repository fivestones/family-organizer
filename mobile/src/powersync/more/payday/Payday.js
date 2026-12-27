import React, { useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { formatReward } from '../../../../../lib/money';
import { formatBalances } from '../../../../../lib/money-format';
import { NEEDS_CONNECTION, periodKey, usePaydayDesk } from '../../../../../lib/payday/usePaydayDesk';
import { dayName, daySpanName } from '../../../lib/data';
import { radii, spacing, withAlpha } from '../../../theme/tokens';
import { confirm } from '../../checkoff';
import { useSession } from '../../session';
import { Button } from '../../tasks/pieces';
import { useFamilyDay } from '../../time';
import { MorePage, Notice, ParentOnly, useMoreStyles } from '../pieces';
import { Period, SkippedPeriod } from './Period';
import { RewardPaid } from './RewardPaid';

// Payday: what everyone has earned, and paying it. The figures and the paying are the web page's own, from
// lib/payday/usePaydayDesk.ts.

const NAME = 'Allowance Distribution';

export function Payday() {
  return (
    <ParentOnly title={NAME} why="Log in as a parent to see what everyone has earned, and to pay it.">
      <Desk />
    </ParentOnly>
  );
}

const ask = async ({ title, description, confirmLabel, run }) => {
  if (await confirm(title, description, confirmLabel)) run();
};

function Desk() {
  const { colors, styles } = useMoreStyles();
  const own = useMemo(() => createStyles(colors), [colors]);
  const { frozen } = useSession();
  const { today, isLoading: isDayLoading } = useFamilyDay();
  const desk = usePaydayDesk({ day: today, isDayLoading, ask });
  const [rewards, setRewards] = useState(null);
  const page = useRef(null);
  const places = useRef(new Map());
  const { board, checked, choreTitles, memberNames, moneyText, offline, queue, results, sum, unitDefinitions } = desk;
  const isHeld = desk.locked || frozen;
  const outcomes = Object.entries(results);
  const waiting = desk.waitingToSend === 0 ? '' : ` ${desk.waitingToSend === 1 ? 'One change is' : `${desk.waitingToSend} changes are`} waiting to send.`;

  return (
    <MorePage title={NAME} subtitle="What everyone has earned, and paying it into their envelopes.">
      <ScrollView ref={page} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={styles.content}>
        {frozen ? <Notice title="Changes are paused on the family server" /> : null}
        {desk.isLoading ? <Notice title="Loading…" /> : desk.error ? <Notice title="Could not load the allowances">{desk.error.message}</Notice> : (
          <>
            {queue.length > 0 || outcomes.length > 0 ? (
              <View style={styles.card} testID="payday-ready">
                {queue.length > 0 ? (
                  <>
                    <View style={styles.between}>
                      <Text style={styles.sectionTitle} accessibilityRole="header">Ready to deposit</Text>
                      <Text style={own.total}>{sum(queue)}</Text>
                    </View>
                    {queue.map((row) => {
                      const { id, name } = row.allowance.member;
                      const isChosen = checked.includes(row);
                      return (
                        <View key={id} style={own.ready}>
                          <Pressable
                            testID={`payday-choose-${id}`}
                            accessibilityRole="checkbox"
                            accessibilityLabel={`Pay ${name}`}
                            accessibilityState={{ checked: isChosen, disabled: isHeld }}
                            disabled={isHeld}
                            onPress={() => desk.toggle(id)}
                            style={own.choose}
                          >
                            <Ionicons name={isChosen ? 'checkbox' : 'square-outline'} size={24} color={isChosen ? colors.accentMore : colors.inkMuted} />
                            <View style={styles.copy}>
                              <Text style={styles.label}>{name}</Text>
                              <Text style={styles.meta}>{desk.describeReady(row)}</Text>
                            </View>
                            <Text style={own.amount}>{moneyText(row.amounts)}</Text>
                          </Pressable>
                          <Pressable accessibilityRole="button" accessibilityLabel={`See what ${name} has earned`} hitSlop={8} onPress={() => page.current?.scrollTo({ y: places.current.get(id) ?? 0, animated: true })}>
                            <Ionicons name="chevron-down" size={20} color={colors.inkMuted} />
                          </Pressable>
                        </View>
                      );
                    })}
                    <View style={styles.line}>
                      <Button label={checked.length === queue.length ? 'Clear' : 'Select All'} disabled={isHeld} onPress={desk.toggleAll} />
                      <Button
                        testID="payday-pay-selected"
                        kind="primary"
                        label={desk.payingGroup ? 'Paying…' : `${checked.some((row) => results[row.allowance.member.id]?.ok === false) ? 'Try Again' : 'Pay'}${checked.length > 0 ? ` ${sum(checked)}` : ''}`}
                        disabled={isHeld || offline || checked.length === 0}
                        onPress={desk.paySelected}
                      />
                    </View>
                    {!desk.locked && (offline || checked.length === 0) ? <Text style={styles.meta}>{offline ? NEEDS_CONNECTION : 'Choose who to pay'}</Text> : null}
                  </>
                ) : null}
                <View accessibilityLiveRegion="polite" testID="payday-outcomes">
                  {outcomes.map(([id, { ok, message }]) => (
                    <Text key={id} style={[styles.error, ok && { color: colors.success }]}>{memberNames.get(id)}: {message}</Text>
                  ))}
                </View>
              </View>
            ) : null}

            {offline ? <Notice title={NEEDS_CONNECTION}>{`Chores checked off here are kept, and the figures catch up when this device is back online.${waiting}`}</Notice> : null}
            {board.paydays.length === 0 ? <Notice title="There is no family payday yet">Set one on the web, in Settings, to include everyone’s fixed rewards.</Notice> : null}
            {board.unscheduled.map((item) => (
              <Notice key={item.choreId + item.day} title={`${memberNames.get(item.memberId)}: ${choreTitles.get(item.choreId)}, ${formatReward(item.amount, item.unit, unitDefinitions)}`}>
                {`No payday covers ${dayName(item.day, 'full', { today })}. Choose one that does on the web, in Settings.`}
              </Notice>
            ))}

            {desk.allowances.map((allowance) => (
              <View key={allowance.member.id} onLayout={({ nativeEvent }) => places.current.set(allowance.member.id, nativeEvent.layout.y)}>
                <Person desk={desk} allowance={allowance} today={today} isHeld={isHeld} onRewards={(found) => setRewards({ member: allowance.member, rewards: found })} />
              </View>
            ))}
            <Text style={styles.meta}>A period that has not been paid follows the chores as they are now, so changing weights, turns or days off can change it. Once paid, its entries stay as they are.</Text>
          </>
        )}
      </ScrollView>
      {rewards ? <RewardPaid member={rewards.member} rewards={rewards.rewards} unitDefinitions={unitDefinitions} onLink={desk.linkReward} onClose={() => setRewards(null)} /> : null}
    </MorePage>
  );
}

/** Everything about one person's allowance. With nothing due it is one line, which opens. */
function Person({ desk, allowance, today, isHeld, onRewards }) {
  const { colors, styles } = useMoreStyles();
  const own = useMemo(() => createStyles(colors), [colors]);
  const { member, unit } = allowance;
  const [isOpen, setOpen] = useState(false);
  const [showsPaid, setShowsPaid] = useState(false);
  const [showsSkipped, setShowsSkipped] = useState(false);
  const periods = [...allowance.corrections, ...allowance.pending];
  const paid = desk.board.settlements.filter((settlement) => settlement.familyMemberId === member.id && settlement.outcome === 'paid');
  const terms = desk.termsOf(member.id);
  const result = desk.results[member.id];
  const hasSomething = periods.length > 0 || allowance.skipped.length > 0;
  const totals = desk.totalsOf(allowance);
  const alsoIn = [
    totals.fixedInUnit > 0 ? `${formatBalances({ [unit]: totals.fixedInUnit }, desk.unitDefinitions)} of it is from fixed rewards.` : null,
    Object.keys(totals.newOther).length > 0 ? `Also deposits ${desk.moneyText(totals.newOther)}.` : null,
  ].filter(Boolean).join(' ');

  return (
    <View style={styles.card} testID={`payday-person-${member.id}`}>
      <Pressable accessibilityRole={hasSomething ? 'header' : 'button'} accessibilityState={hasSomething ? {} : { expanded: isOpen }} disabled={hasSomething} onPress={() => setOpen(!isOpen)} style={styles.between}>
        <View style={styles.copy}>
          <Text style={styles.sectionTitle}>{member.name}</Text>
          <Text style={styles.meta}>
            {terms?.amount && terms.unit ? `${formatBalances({ [terms.unit]: terms.amount }, desk.unitDefinitions)} each period` : 'Rewards only'} • {terms?.schedule ? 'A payday of their own' : 'The family’s payday'}
          </Text>
        </View>
        {hasSomething ? null : (
          <View style={styles.line}>
            <Text style={styles.meta}>Nothing due</Text>
            <Ionicons name={isOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.inkMuted} />
          </View>
        )}
      </Pressable>
      {result ? <Text style={[styles.error, result.ok && { color: colors.success }]}>{result.message}</Text> : null}

      {(hasSomething || isOpen) && paid.length > 0 ? (
        <Fold title={`Already paid (${paid.length})`} isOpen={showsPaid} onPress={() => setShowsPaid(!showsPaid)}>
          {[...paid].reverse().map((settlement) => (
            <Text key={settlement.id} style={styles.body}>
              {daySpanName(settlement.periodStart, settlement.periodEnd, 'short', { today })}{settlement.revision ? ', a correction' : ''}: {desk.moneyText(settlement.paid)}
            </Text>
          ))}
        </Fold>
      ) : null}
      {isOpen && !hasSomething && paid.length === 0 ? <Text style={styles.body}>Nothing has been paid yet, and no period is due.</Text> : null}

      {periods.map((review) => <Period key={periodKey(review)} desk={desk} allowance={allowance} review={review} today={today} isHeld={isHeld} onRewards={onRewards} />)}

      {allowance.skipped.length > 0 ? (
        <Fold title={`Skipped periods with later changes (${allowance.skipped.length})`} isOpen={showsSkipped} onPress={() => setShowsSkipped(!showsSkipped)}>
          {allowance.skipped.map((review) => <SkippedPeriod key={periodKey(review)} desk={desk} allowance={allowance} review={review} today={today} isHeld={isHeld} />)}
        </Fold>
      ) : null}

      {periods.length > 1 ? (
        <View style={own.together}>
          <View style={styles.between}>
            <Text style={styles.label}>Total due</Text>
            <Text style={own.total}>{formatBalances({ [unit]: totals.total }, desk.unitDefinitions)}</Text>
          </View>
          {alsoIn ? <Text style={styles.meta}>{alsoIn}</Text> : null}
          <Button
            testID={`payday-pay-all-${member.id}`}
            kind={totals.total < 0 ? 'danger' : 'primary'}
            label={desk.processingMemberId === member.id ? 'Paying…' : totals.total < 0 ? 'Withdraw It All' : 'Deposit It All'}
            disabled={isHeld || totals.whyNot !== null}
            onPress={() => desk.payTogether(allowance)}
          />
          {totals.whyNot ? <Text style={styles.meta}>{totals.whyNot}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

function Fold({ title, isOpen, onPress, children }) {
  const { colors, styles } = useMoreStyles();
  const own = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={own.fold}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: isOpen }} onPress={onPress} style={styles.between}>
        <Text style={[styles.meta, styles.copy, own.foldTitle]}>{title}</Text>
        <Ionicons name={isOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.inkMuted} />
      </Pressable>
      {isOpen ? children : null}
    </View>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
    total: { color: colors.ink, fontWeight: '800', fontSize: 18, fontVariant: ['tabular-nums'] },
    amount: { color: colors.ink, fontWeight: '800', fontSize: 15, fontVariant: ['tabular-nums'] },
    ready: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: spacing.sm },
    choose: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    together: { gap: spacing.sm, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: spacing.sm },
    fold: { gap: spacing.sm, borderRadius: radii.sm, backgroundColor: withAlpha(colors.locked, 0.12), padding: spacing.sm },
    foldTitle: { fontWeight: '700' },
  });
