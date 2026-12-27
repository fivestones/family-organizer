import React, { useMemo, useState } from 'react';
import { Pressable, Text } from 'react-native';
import { formatBalances } from '../../../../../lib/money-format';
import { dayName, momentDayName, useEnvelopes, useLedger } from '../../../lib/data';
import { Field } from '../../finance/fields';
import { FormSheet } from '../../finance/FormSheet';
import { useLook } from '../../finance/look';
import { useGoing } from '../../messages/going';

/**
 * For a fixed reward a parent already paid by hand: they pick the reward, then the deposit that paid it, from the
 * member's own deposits in the reward's currency. Nothing is matched for them, by amount or by what a deposit says.
 */
export function RewardPaid({ member, rewards, unitDefinitions, onLink, onClose }) {
  const { styles } = useLook();
  const sheet = useGoing(onClose);
  const [completionId, setCompletionId] = useState(rewards.length === 1 ? rewards[0].completionId : null);
  const [transactionId, setTransactionId] = useState(null);
  const envelopes = useEnvelopes(member.id);
  const envelopeIds = useMemo(() => envelopes.data.map(({ id }) => id), [envelopes.data]);
  const ledger = useLedger({ envelopeIds, limit: 200 }, { enabled: envelopeIds.length > 0 });
  const reward = rewards.find((each) => each.completionId === completionId);
  const deposits = useMemo(
    () => (reward ? ledger.data.filter(({ type, amount, currency }) => type === 'deposit' && amount > 0 && currency.toUpperCase() === reward.unit.toUpperCase()).slice(0, 20) : []),
    [ledger.data, reward]
  );
  const isLoading = envelopes.isLoading || ledger.isLoading;
  const reason = !reward ? 'Choose the reward that was paid' : transactionId ? null : isLoading || deposits.length > 0 ? 'Choose the deposit that paid it' : 'There is no deposit to match it to';

  const option = (key, isChosen, title, about, onPress) => (
    <Pressable key={key} testID={`reward-option-${key}`} accessibilityRole="button" accessibilityState={{ selected: isChosen }} onPress={onPress} style={[styles.option, isChosen && styles.chipChosen]}>
      <Text style={[styles.optionText, isChosen && styles.chipTextChosen]}>{title}</Text>
      <Text style={[styles.optionMeta, isChosen && styles.chipTextChosen]}>{about}</Text>
    </Pressable>
  );
  const money = (unit, amount) => formatBalances({ [unit]: amount }, unitDefinitions);

  return (
    <FormSheet name="reward" sheet={sheet} title="Reward Already Paid" about="It is then left out of every payment" submitLabel="Record" reason={reason} onSubmit={() => onLink(reward.completionId, transactionId)}>
      <Field label="Reward">
        {rewards.map((each) =>
          option(each.completionId, each === reward, each.choreTitle, `${dayName(each.dateDue, 'short')} • ${money(each.unit, each.amount)}`, () => {
            setCompletionId(each.completionId);
            setTransactionId(null);
          })
        )}
      </Field>
      {reward ? (
        <Field label="Deposit that paid it">
          {deposits.length === 0 && !isLoading ? <Text style={styles.text}>There are no deposits in {reward.unit.toUpperCase()} to {member.name}’s envelopes.</Text> : null}
          {deposits.map((entry) => option(entry.id, entry.id === transactionId, entry.description || 'Deposit', `${momentDayName(entry.createdAt, 'short')} • ${money(entry.currency, entry.amount)}`, () => setTransactionId(entry.id)))}
        </Field>
      ) : null}
    </FormSheet>
  );
}
