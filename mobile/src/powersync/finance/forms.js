import React, { useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { currencyName, isMoney, requestFinance, setDefaultEnvelope, sourceEnvelope, spendable, updateEnvelope } from '../../lib/data';
import { heldIn } from '../../../../lib/money';
import { currencyAsked, NOTHING_ASKED, whyNotAmount, whyNotMove } from '../../../../lib/money-asked';
import { formatBalances } from '../../../../lib/money-format';
import { NEEDS_A_PARENT } from '../../../../lib/withdrawals';
import { withAlpha } from '../../theme/tokens';
import { useGoing } from '../messages/going';
import { Amount, Chips, CurrencyChoice, EnvelopeOptions, Field, Words } from './fields';
import { FormSheet } from './FormSheet';
import { useLook } from './look';
import { countOfEnvelopes, heldInWords } from './money';

// The sheets of the Finance tab. Each is given `owner`, whose money it is; `envelopes`, everyone's; `money`, the
// currencies and units; and `awaited`, the envelopes whose new balance is still on its way to this phone. The server
// has the last word on all of them.

const startingEnvelope = (envelopes) => (envelopes.find((envelope) => envelope.isDefault) ?? envelopes[0])?.id ?? null;
const about = (owner, mine) => `${owner.name} • ${countOfEnvelopes(mine.length)}`;

/** An envelope of its own, or `envelope` with another name, goal or place as the default. */
export function EnvelopeForm({ owner, envelopes, envelope, money, onClose }) {
  const { colors, styles } = useLook();
  const sheet = useGoing(onClose);
  const mine = envelopes.filter((other) => other.familyMemberId === owner.id);
  const isFirst = !envelope && mine.length === 0;
  // It is their default already, so there is only making another one theirs.
  const isDefaultForGood = isFirst || Boolean(envelope?.isDefault);

  const [name, setName] = useState(envelope ? envelope.name : isFirst ? 'Savings' : '');
  const [description, setDescription] = useState(envelope?.description ?? '');
  const [goal, setGoal] = useState(envelope?.goalAmount ? String(envelope.goalAmount) : '');
  const [goalCurrency, setGoalCurrency] = useState(envelope?.goalCurrency ?? money.main);
  const [isDefault, setDefault] = useState(isDefaultForGood);
  const goalCurrencies = money.currencies.includes(goalCurrency) ? money.currencies : [...money.currencies, goalCurrency];

  const wrongGoal = goal.trim() ? whyNotAmount(goal, goalCurrency, money.units) : null;
  const reason = !name.trim() ? 'Give it a name' : wrongGoal ? `The goal: ${wrongGoal.charAt(0).toLowerCase()}${wrongGoal.slice(1)}` : null;

  const save = async () => {
    const fields = { name: name.trim(), description: description.trim() || null, goalAmount: goal.trim() ? Number(goal) : null, goalCurrency: goal.trim() ? goalCurrency : null };
    if (!envelope) return requestFinance({ operation: 'create-envelope', familyMemberId: owner.id, isDefault, ...fields });
    await updateEnvelope(envelope.id, fields);
    if (isDefault && !envelope.isDefault) await setDefaultEnvelope(owner.id, envelope.id);
    return undefined;
  };

  return (
    <FormSheet sheet={sheet} title={envelope ? 'Edit Envelope' : 'Add Envelope'} about={about(owner, mine)} submitLabel={envelope ? 'Save' : 'Create'} reason={reason} onSubmit={save}>
      <Field label="Envelope Name">
        <Words testID="finance-envelope-name-input" accessibilityLabel="Envelope name" value={name} onChangeText={setName} placeholder="Savings" />
      </Field>
      <Field label="Description (optional)">
        <Words testID="finance-envelope-description-input" accessibilityLabel="Envelope description" isLong value={description} onChangeText={setDescription} placeholder="School spending" />
      </Field>
      <Field label="Savings Goal (optional)">
        <Amount testID="finance-envelope-goal-input" accessibilityLabel="Savings goal" value={goal} onChange={setGoal} placeholder="No goal" />
        {goal.trim() && goalCurrencies.length > 1 ? (
          <Chips testID="finance-goal-currency" options={goalCurrencies.map((code) => ({ value: code, label: code }))} chosen={goalCurrency} onChoose={setGoalCurrency} />
        ) : null}
      </Field>
      <View style={styles.switchRow}>
        <View style={styles.fills}>
          <Text style={styles.switchTitle}>Set as default envelope</Text>
          <Text style={styles.hint}>
            {isFirst ? 'The first envelope is always the default: money goes into it when nobody says where.'
              : isDefaultForGood ? 'This is the default. To change that, make another envelope the default.'
              : 'Money goes into the default envelope when nobody says where.'}
          </Text>
        </View>
        <Switch
          accessibilityLabel="Set as default envelope"
          value={isDefault}
          onValueChange={setDefault}
          disabled={isDefaultForGood}
          trackColor={{ false: withAlpha(colors.locked, 0.72), true: withAlpha(colors.accentFinance, 0.42) }}
          thumbColor={isDefault ? colors.accentFinance : colors.panelElevated}
        />
      </View>
    </FormSheet>
  );
}

/** Puts an envelope away. What it holds goes into another of the same person's, and another takes over as the default. */
export function DeleteForm({ owner, envelopes, money, onClose }) {
  const { styles } = useLook();
  const sheet = useGoing(onClose);
  const mine = envelopes.filter((other) => other.familyMemberId === owner.id);
  // Nothing is chosen for them: the default is the one least likely to be meant.
  const [envelopeId, setEnvelopeId] = useState(null);
  const [chosenTarget, setTarget] = useState(null);
  const [chosenDefault, setNewDefault] = useState(null);

  const envelope = mine.find((other) => other.id === envelopeId);
  const others = envelope ? mine.filter((other) => other.id !== envelope.id) : [];
  const has = (id) => (others.some((other) => other.id === id) ? id : null);
  const only = others.length === 1 ? others[0].id : null;
  const hasMoney = envelope ? Object.values(envelope.balances).some((amount) => amount !== 0) : false;
  const newDefault = envelope?.isDefault ? (only ?? has(chosenDefault)) : null;
  // The server is always told of somewhere. For an empty envelope it is a formality.
  const target = hasMoney ? (only ?? has(chosenTarget)) : (newDefault ?? others[0]?.id ?? null);
  const reason = mine.length < 2 ? 'The only envelope cannot be deleted'
    : !envelope ? 'Choose the envelope to delete'
    : hasMoney && !target ? 'Choose where its money goes'
    : envelope.isDefault && !newDefault ? 'Choose a new default'
    : null;
  const held = ({ balances }) => heldInWords(balances, money.main, money.units);

  return (
    <FormSheet
      sheet={sheet}
      title="Delete Envelope"
      about={about(owner, mine)}
      submitLabel="Delete"
      savingLabel="Deleting…"
      isDanger
      reason={reason}
      onSubmit={() => requestFinance({ operation: 'archive', envelopeId: envelope.id, transferToEnvelopeId: target, newDefaultEnvelopeId: newDefault })}
    >
      <Field label="Envelope to Delete">
        <EnvelopeOptions testID="finance-source-envelope" envelopes={mine} chosen={envelopeId} onChoose={setEnvelopeId} meta={held} />
      </Field>
      {envelope && hasMoney && others.length > 0 ? (
        <Field label="Its Money Goes To">
          <EnvelopeOptions testID="finance-destination-envelope" envelopes={others} chosen={target} onChoose={setTarget} meta={held} />
        </Field>
      ) : null}
      {envelope?.isDefault && others.length > 1 ? (
        <Field label="New Default">
          <Chips testID="finance-new-default" options={others.map((other) => ({ value: other.id, label: other.name || 'Untitled envelope' }))} chosen={newDefault} onChoose={setNewDefault} />
        </Field>
      ) : null}
      {envelope && others.length > 0 ? (
        <Text style={styles.warning}>
          {hasMoney ? `Deleting ${envelope.name} moves all it holds. ` : `${envelope.name} is empty. `}
          {envelope.isDefault && only ? `${others[0].name} becomes the default. ` : ''}
          It cannot be undone, and its transactions stay in the history.
        </Text>
      ) : null}
    </FormSheet>
  );
}

/** Money from outside, into an envelope. */
export function DepositForm({ owner, envelopes, money, onClose }) {
  const sheet = useGoing(onClose);
  const mine = envelopes.filter((other) => other.familyMemberId === owner.id);
  const [envelopeId, setEnvelopeId] = useState(() => startingEnvelope(mine));
  const [currency, setCurrency] = useState(money.main);
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const into = mine.find((envelope) => envelope.id === envelopeId);
  const reason = !into ? 'Choose an envelope' : !currency ? 'Choose a currency' : whyNotAmount(amount, currency, money.units);

  return (
    <FormSheet
      sheet={sheet}
      title="Deposit Funds"
      about={about(owner, mine)}
      submitLabel="Deposit"
      savingLabel="Depositing…"
      reason={reason}
      onSubmit={() => requestFinance({ operation: 'deposit', envelopeId: into.id, amount: Number(amount), currency, description: description.trim() || `Deposit to ${into.name}` })}
    >
      <Field label="Amount" note={currency ? currencyName(currency, money.units) : ''}>
        <Amount testID="finance-money-amount-input" accessibilityLabel="Amount" value={amount} onChange={setAmount} />
      </Field>
      <CurrencyChoice choices={money.choices} chosen={currency} onChoose={setCurrency} />
      <Field label="Into Envelope">
        <EnvelopeOptions testID="finance-source-envelope" envelopes={mine} chosen={envelopeId} onChoose={setEnvelopeId} meta={({ balances }) => heldInWords(balances, money.main, money.units)} />
      </Field>
      <Field label="Description (optional)">
        <Words testID="finance-money-description-input" accessibilityLabel="Description" value={description} onChangeText={setDescription} placeholder="Birthday money" />
      </Field>
    </FormSheet>
  );
}

/** How much to take from an envelope and, only where it holds more than one currency, in which. */
function MoneyFrom({ from, asked, onChange, money }) {
  const currency = currencyAsked(asked, from, money.main);
  const held = from ? spendable(from.balances, money.main) : [];
  const available = from && currency ? heldIn(from, currency, money.units) : 0;
  const inWords = (code) => formatBalances({ [code]: heldIn(from, code, money.units) }, money.units);
  return (
    <>
      <Field label="Amount" note={available > 0 ? `${inWords(currency)} available` : ''}>
        {/* Once an amount is typed it is an amount of this currency, whatever arrives in the envelope meanwhile. */}
        <Amount testID="finance-money-amount-input" accessibilityLabel="Amount" value={asked.amount} onChange={(amount) => onChange({ currency, amount })} />
      </Field>
      {held.length > 1 ? (
        <Field label="Currency">
          <Chips testID="finance-currency" options={held.map((code) => ({ value: code, label: code, meta: inWords(code) }))} chosen={currency} onChoose={(code) => onChange({ ...asked, currency: code })} />
        </Field>
      ) : null}
    </>
  );
}

function useMoneyOut({ owner, envelopes, money, awaited }) {
  const mine = envelopes.filter((other) => other.familyMemberId === owner.id);
  // The only one with anything in it, before the one that is their default.
  const [envelopeId, setEnvelopeId] = useState(() => sourceEnvelope(mine, null)?.id ?? startingEnvelope(mine));
  const [asked, setAsked] = useState(NOTHING_ASKED);
  const [description, setDescription] = useState('');
  const from = mine.find((envelope) => envelope.id === envelopeId);
  const currency = currencyAsked(asked, from, money.main);
  return {
    mine, from, asked, setAsked, currency, description, setDescription,
    chooseFrom(id) {
      setEnvelopeId(id);
      setAsked(({ amount }) => ({ currency: null, amount }));
    },
    reason: whyNotMove({ from, currency, amount: asked.amount, isAwaited: Boolean(from && awaited.has(from.id)), units: money.units }),
  };
}

/** Money out of an envelope, to be spent. `needsParent` for whoever is not one: a parent hands it over, and so has to agree. */
export function WithdrawForm({ onClose, needsParent, ...given }) {
  const { styles } = useLook();
  const { owner, money } = given;
  const sheet = useGoing(onClose);
  const { mine, from, asked, setAsked, currency, description, setDescription, chooseFrom, reason } = useMoneyOut(given);
  return (
    <FormSheet
      sheet={sheet}
      title="Withdraw Funds"
      about={about(owner, mine)}
      submitLabel={needsParent ? 'Ask' : 'Withdraw'}
      savingLabel={needsParent ? 'Asking…' : 'Withdrawing…'}
      reason={reason}
      onSubmit={() => requestFinance({ operation: 'withdraw', envelopeId: from.id, amount: Number(asked.amount), currency, description: description.trim() || `Withdrawal from ${from.name}` })}
    >
      <MoneyFrom from={from} asked={asked} onChange={setAsked} money={money} />
      <Field label="From Envelope">
        <EnvelopeOptions testID="finance-source-envelope" envelopes={mine} chosen={from?.id} onChoose={chooseFrom} meta={({ balances }) => heldInWords(balances, money.main, money.units)} />
      </Field>
      <Field label="Description (optional)">
        <Words testID="finance-money-description-input" accessibilityLabel="Description" value={description} onChangeText={setDescription} placeholder={needsParent ? 'What it is for' : 'Cash out'} />
      </Field>
      {needsParent ? <Text style={styles.hint}>{NEEDS_A_PARENT}</Text> : null}
    </FormSheet>
  );
}

/** Money from one envelope to another: one of their own, or someone else's. `people` is the family in order, by name. */
export function TransferForm({ onClose, people, ...given }) {
  const { styles } = useLook();
  const { owner, envelopes, money } = given;
  const sheet = useGoing(onClose);
  const { mine, from, asked, setAsked, currency, description, setDescription, chooseFrom, reason } = useMoneyOut(given);
  const [chosenId, setChosenId] = useState(null);

  // Their own first, and then everyone else's.
  const places = [...people]
    .sort((left, right) => Number(right.id === owner.id) - Number(left.id === owner.id))
    .map((person) => ({ person, envelopes: envelopes.filter((envelope) => envelope.familyMemberId === person.id && envelope.id !== from?.id) }))
    .filter((place) => place.envelopes.length > 0);
  const all = places.flatMap((place) => place.envelopes);
  // Nothing is chosen for them unless there is nothing to choose: the money may be going to someone else.
  const to = all.length === 1 ? all[0] : all.find((envelope) => envelope.id === chosenId);
  const recipient = to && to.familyMemberId !== owner.id ? people.find((person) => person.id === to.familyMemberId) : null;
  const isNewThere = Boolean(to && currency && !Object.prototype.hasOwnProperty.call(to.balances, currency));

  const send = () => {
    const both = { sourceEnvelopeId: from.id, destinationEnvelopeId: to.id, amount: Number(asked.amount), currency };
    return requestFinance(recipient ? { operation: 'transfer-person', ...both, description: description.trim() || `Transfer from ${from.name} to ${to.name}` } : { operation: 'transfer', ...both });
  };

  return (
    <FormSheet sheet={sheet} title="Transfer Funds" about={about(owner, mine)} submitLabel="Transfer" savingLabel="Transferring…" reason={reason ?? (to ? null : 'Choose where it goes')} onSubmit={send}>
      <MoneyFrom from={from} asked={asked} onChange={setAsked} money={money} />
      <Field label="From Envelope">
        <EnvelopeOptions testID="finance-source-envelope" envelopes={mine} chosen={from?.id} onChoose={chooseFrom} meta={({ balances }) => heldInWords(balances, money.main, money.units)} />
      </Field>
      <Field label="To Envelope">
        {places.map((place) => (
          <View key={place.person.id} style={styles.cards}>
            <Text style={styles.whose}>{place.person.name}</Text>
            <EnvelopeOptions testID="finance-destination-envelope" envelopes={place.envelopes} chosen={to?.id} onChoose={setChosenId} meta={({ balances }) => heldInWords(balances, money.main, money.units)} />
          </View>
        ))}
      </Field>
      {isNewThere && isMoney(currency, money.units) ? <Text style={styles.hint}>{to.name} has no {currency} yet. It arrives there as {currency}: nothing is exchanged.</Text> : null}
      {recipient ? (
        <Field label="Description (optional)">
          <Words testID="finance-money-description-input" accessibilityLabel="Description" value={description} onChangeText={setDescription} placeholder="For the movie ticket" />
        </Field>
      ) : null}
    </FormSheet>
  );
}
