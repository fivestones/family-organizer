import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { alsoPays, heldRewardLines, periodSum, rewardsIn, settledPeriodWords } from '../../../../../lib/payday/period-words';
import { isDebitPlan, periodKey } from '../../../../../lib/payday/usePaydayDesk';
import { dayName, daySpanName } from '../../../lib/data';
import { radii, spacing, withAlpha } from '../../../theme/tokens';
import { Amount } from '../../finance/fields';
import { Button, Pill } from '../../tasks/pieces';
import { useMoreStyles } from '../pieces';

/** One period of someone's allowance that is due, still running, or was settled and has changed since. */
export function Period({ desk, allowance: whole, review, today, isHeld, onRewards }) {
  const { colors, styles } = useMoreStyles();
  const own = useMemo(() => createStyles(colors), [colors]);
  const { choreTitles, memberNames, offline, precision, unitDefinitions } = desk;
  const unit = review.unit ?? Object.keys(review.due)[0] ?? whole.unit;
  const allowance = { ...whole, unit };
  const plan = desk.planFor(review, unit);
  const isCorrection = review.kind !== 'new';
  const isInProgress = !isCorrection && review.state !== 'due';
  const isDebit = isDebitPlan(plan);
  const names = { choreTitles, memberNames, unitDefinitions };
  const words = { ...names, currency: unit, editedAmount: isInProgress ? null : plan.edited, precision: precision(unit) };
  const settled = isCorrection ? settledPeriodWords(review, words) : null;
  const rewards = isCorrection || isInProgress ? [] : rewardsIn(review, choreTitles);
  const also = isCorrection || isInProgress ? null : alsoPays(review, unit, unitDefinitions, desk.moneyText);
  const whyNot = desk.whyNotPay(review, unit);
  const isBusy = desk.processingMemberId === allowance.member.id;
  const lastDay = dayName(review.periodEnd, 'full', { today });

  return (
    <View testID={`payday-period-${periodKey(review)}`} style={[own.period, isCorrection && own.correction]}>
      <View style={styles.between}>
        <Text style={[styles.cardTitle, styles.copy]}>{daySpanName(review.periodStart, review.periodEnd, 'short', { today })}</Text>
        {isInProgress ? <Pill label={review.periodEnd < today ? 'Ended' : 'In progress'} tone="accent" /> : isCorrection ? <Pill label={review.reviewReason ? 'Needs review' : 'Correction'} tone="warning" /> : null}
      </View>
      {review.scheduleReview ? (
        <Text style={own.warning}>
          Only part of a period ({Math.round(review.fraction * 100)}% of one). {Object.keys(review.base).length > 0 ? `Its base is ${desk.moneyText(review.base)}. ` : ''}Check the dates, and pay it by itself.
        </Text>
      ) : null}
      {review.baseChange ? <Text style={styles.body}>The allowance changed from {dayName(review.baseChange.since, 'short', { today })}: {desk.baseText(review.baseChange.from)} to {desk.baseText(review.baseChange.to)} for this period</Text> : null}
      {isInProgress && review.payableOn ? <Text style={styles.meta}>Ready to pay {dayName(review.payableOn, 'short', { today })}</Text> : null}

      <Sum lines={settled ? settled.sum : periodSum(review, { ...words, isInProgress })} />
      {settled ? <Changes lines={[...settled.jobs, ...settled.changes]} /> : null}
      {heldRewardLines(review, { ...names, withDay: isCorrection }).map(({ key, text }) => <Text key={key} style={styles.meta}>{text}</Text>)}
      {settled?.reason ? <Text style={own.warning}>{settled.reason}</Text> : null}

      {isInProgress ? null : (
        <>
          <View style={own.pay}>
            <Text style={styles.label}>{unit}</Text>
            <View style={styles.copy}>
              <Amount
                testID={`payday-amount-${periodKey(review)}`}
                accessibilityLabel={`${isCorrection ? 'Correction' : 'Period'} amount for the period ending ${lastDay}`}
                keyboardType={isCorrection ? 'numbers-and-punctuation' : 'decimal-pad'}
                editable={!isHeld && Boolean(review.unit)}
                selectTextOnFocus
                value={review.unit ? desk.typedFor(review, unit) : String(plan.amountInUnit)}
                onChange={(value) => desk.typeAmount(review, value)}
              />
            </View>
            <Button
              kind={isDebit ? 'danger' : 'primary'}
              label={isBusy ? 'Paying…' : isDebit ? 'Withdraw' : 'Deposit'}
              accessibilityLabel={`${isDebit ? 'Withdraw' : 'Deposit'} for the period ending ${lastDay}`}
              disabled={isHeld || whyNot !== null}
              onPress={() => desk.payPeriod(allowance, review)}
            />
          </View>
          {whyNot ? <Text style={styles.meta}>{whyNot}</Text> : null}
          {also ? <Text style={styles.meta}>{also}</Text> : null}
          <View style={styles.line}>
            <Button label={isCorrection ? 'Leave It' : 'Skip'} accessibilityLabel={`Skip the period ending ${lastDay}`} disabled={isHeld || offline} onPress={() => desk.skipPeriod(allowance, review)} />
            {rewards.length > 0 ? <Button label="A Reward Was Paid by Hand" disabled={isHeld || offline} onPress={() => onRewards(rewards)} /> : null}
          </View>
        </>
      )}
    </View>
  );
}

/** A period a parent skipped, whose work has changed since. */
export function SkippedPeriod({ desk, allowance, review, today, isHeld }) {
  const { colors, styles } = useMoreStyles();
  const own = useMemo(() => createStyles(colors), [colors]);
  const { unit } = allowance;
  const { choreTitles, memberNames, precision, unitDefinitions } = desk;
  const plan = desk.planFor(review, unit);
  const { sum, jobs, changes, reason } = settledPeriodWords(review, { currency: unit, choreTitles, memberNames, precision: precision(unit), unitDefinitions });
  return (
    <View testID={`payday-period-${periodKey(review)}`} style={own.period}>
      <Text style={styles.cardTitle}>{daySpanName(review.periodStart, review.periodEnd, 'short', { today })}</Text>
      <Sum lines={sum} />
      <Changes lines={[...jobs, ...changes]} />
      <Text style={own.warning}>{reason}</Text>
      <Button
        label={`${isDebitPlan(plan) ? 'Reopen and Take Back' : 'Reopen and Pay'} ${desk.movedText({ [unit]: plan.amountInUnit, ...plan.other })}`}
        disabled={isHeld || desk.offline}
        onPress={() => desk.payPeriod(allowance, review)}
      />
    </View>
  );
}

/** A sum that reads top to bottom, and what it comes to under a line. */
function Sum({ lines }) {
  const { colors, styles } = useMoreStyles();
  const own = useMemo(() => createStyles(colors), [colors]);
  return lines.map(({ label, notes, figure, isTotal }) => (
    <View key={label} style={[own.sumLine, isTotal && own.sumTotal]}>
      <View style={styles.copy}>
        <Text style={[styles.label, isTotal && own.strong]}>{label}</Text>
        {notes.map((note) => <Text key={note} style={styles.meta}>{note}</Text>)}
      </View>
      <Text style={[own.figure, isTotal && own.strong]}>{figure}</Text>
    </View>
  ));
}

function Changes({ lines }) {
  const { colors, styles } = useMoreStyles();
  const own = useMemo(() => createStyles(colors), [colors]);
  return lines.map(({ key, label, detail, figure }) => (
    <View key={key} style={own.sumLine}>
      <View style={styles.copy}>
        <Text style={[styles.meta, own.changed]}>{label}</Text>
        {detail ? <Text style={styles.meta}>{detail}</Text> : null}
      </View>
      <Text style={[styles.meta, own.changedBy]}>{figure}</Text>
    </View>
  ));
}

const createStyles = (colors) =>
  StyleSheet.create({
    period: { gap: spacing.sm, borderRadius: radii.sm, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.panel, padding: spacing.md },
    correction: { borderLeftWidth: 4, borderLeftColor: colors.warning },
    warning: { color: colors.ink, fontSize: 13, lineHeight: 18, borderRadius: radii.sm, overflow: 'hidden', backgroundColor: withAlpha(colors.warning, 0.14), padding: spacing.sm },
    sumLine: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.md },
    sumTotal: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: spacing.sm },
    strong: { fontWeight: '800' },
    figure: { color: colors.ink, fontSize: 14, fontVariant: ['tabular-nums'], textAlign: 'right' },
    changed: { color: colors.ink, fontWeight: '700' },
    changedBy: { maxWidth: '50%', textAlign: 'right', fontVariant: ['tabular-nums'] },
    pay: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  });
