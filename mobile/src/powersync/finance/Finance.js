import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { claimRateRefresh, combineBalances, goalProgress, heldIn, totalBalances } from '../../../../lib/money';
import { WAITING } from '../../../../lib/money-asked';
import { formatBalances } from '../../../../lib/money-format';
import { outcomeInWords, waitingFor } from '../../../../lib/withdrawals';
import { ScreenScaffold } from '../../components/ScreenScaffold';
import {
  balancesAfter,
  dayName,
  describePayday,
  momentName,
  refreshExchangeRates,
  scheduleOn,
  useAwaitedEnvelopes,
  useCurrencies,
  useEnvelopeNames,
  useEnvelopes,
  useExchangeRates,
  useLedger,
  usePaydayVersions,
  useUnitDefinitions,
  useWithdrawals,
  versionOn,
} from '../../lib/data';
import { withAlpha } from '../../theme/tokens';
import { useCheckingOff } from '../CheckingOff';
import { confirm } from '../checkoff';
import { memberName } from '../names';
import { useSession } from '../session';
import { SyncState } from '../SyncState';
import { single } from '../tasks/pieces';
import { useFamilyDay } from '../time';
import { Chips } from './fields';
import { DeleteForm, DepositForm, EnvelopeForm, TransferForm, WithdrawForm } from './forms';
import { useLook } from './look';
import { countOfEnvelopes, heldInWords, ledgerLines } from './money';
import { WithdrawalList } from './Withdrawals';

// The Finance tab: what everyone holds, or one person, and moving it.

const ACTIONS = [
  { kind: 'add-envelope', label: 'Add Envelope', Form: EnvelopeForm },
  { kind: 'delete-envelope', label: 'Delete Envelope', Form: DeleteForm },
  { kind: 'deposit', label: 'Deposit', Form: DepositForm },
  { kind: 'withdraw', label: 'Withdraw', Form: WithdrawForm },
  { kind: 'transfer', label: 'Transfer', Form: TransferForm },
];
/** What a kid may do, with their own money. A withdrawal of theirs waits for a parent to agree. The rest is a parent's. */
const SELF_SERVE = new Set(['add-envelope', 'transfer', 'withdraw']);
const AT_A_TIME = 20;
const EVERY_CURRENCY = 'all';
const EVERY_ENVELOPE = 'all';
const isOf = (id) => (envelope) => envelope.familyMemberId === id;

function Panel({ title, meta, children }) {
  const { styles } = useLook();
  return (
    <View style={styles.panel}>
      <View style={styles.panelTop}>
        <Text style={styles.panelTitle} accessibilityRole="header">{title}</Text>
        {meta ? <Text style={styles.panelMeta}>{meta}</Text> : null}
      </View>
      {children}
    </View>
  );
}

/**
 * All of some balances as one figure in `currency`, or why there is none. `null` where they are in one currency and so
 * are a figure already.
 */
function useTotal(balances, currency, units) {
  const { data: rates } = useExchangeRates();
  const lastAsked = useRef(new Map());
  const combined = useMemo(() => combineBalances({ totalBalances: balances, displayCurrency: currency, unitDefinitions: units, rates }), [balances, currency, rates, units]);
  // Newer rates come by sync, and the figure then works itself out again. With no connection it stands on the old ones.
  useEffect(() => {
    if (combined.lines.length > 1 && claimRateRefresh(combined.pairsNeedingRefresh, lastAsked.current).length > 0) refreshExchangeRates().catch(() => undefined);
  }, [combined]);
  if (combined.lines.length < 2) return null;
  if (combined.total === null) return `No total in ${currency}: there is no exchange rate for ${combined.unrated.join(' or ')} yet`;
  return `About ${formatBalances({ [currency]: combined.total }, units)} in all`;
}

/** What someone is paid and when, on the day it is. */
function Allowance({ person, envelopes, money, versions, today }) {
  const { colors, styles } = useLook();
  const theirs = versions.terms.filter((terms) => terms.memberId === person.id);
  const terms = versionOn(theirs, today);
  const { schedule } = scheduleOn(today, versions.paydays, theirs) ?? {};
  const tone = person.role === 'parent' ? colors.accentMore : colors.warning;
  return (
    <View style={styles.card} testID={`finance-allowance-${person.id}`}>
      <View style={styles.cardTop}>
        <Text style={styles.cardTitle}>{person.name}</Text>
        <View style={[styles.pill, { backgroundColor: withAlpha(tone, 0.12), borderColor: withAlpha(tone, 0.24) }]}>
          <Text style={[styles.pillText, { color: tone }]}>{person.role || 'member'}</Text>
        </View>
      </View>
      <Text style={styles.allowanceAmount}>{terms?.amount && terms.unit ? formatBalances({ [terms.unit]: terms.amount }, money.units) : 'No allowance amount set'}</Text>
      <Text style={styles.hint}>
        {schedule ? describePayday(schedule) : 'No payday set'}
        {schedule && schedule.startDate > today ? ` • starts ${dayName(schedule.startDate, 'short', { today })}` : ''}
      </Text>
      <Text style={styles.allowanceTotal}>Envelope total: {heldInWords(totalBalances(envelopes), money.main, money.units)}</Text>
    </View>
  );
}

/** `onEdit` is there for whoever may change it. */
function Envelope({ envelope, money, rates, isAwaited, onEdit }) {
  const { colors, styles } = useLook();
  const { goalAmount, goalCurrency } = envelope;
  const reached = goalAmount && goalCurrency ? goalProgress(envelope, money.units, rates).percentage : null;
  const name = envelope.name || 'Untitled envelope';
  const inside = (
    <>
      <View style={styles.envelopeTop}>
        <View style={styles.fills}>
          <Text style={styles.scopeTitle}>{name}</Text>
          {envelope.description ? <Text style={styles.envelopeText}>{envelope.description}</Text> : null}
        </View>
        {envelope.isDefault ? (
          <View style={[styles.pill, { borderColor: withAlpha(colors.success, 0.26), backgroundColor: withAlpha(colors.success, 0.12) }]}>
            <Text style={[styles.pillText, { color: colors.success }]}>Default</Text>
          </View>
        ) : null}
        {onEdit ? <Ionicons name="create-outline" size={18} color={colors.inkMuted} /> : null}
      </View>
      {isAwaited ? (
        <View style={styles.waiting}>
          <ActivityIndicator size="small" color={colors.accentFinance} />
          <Text style={styles.hint}>{WAITING}</Text>
        </View>
      ) : (
        <Text style={styles.envelopeHeld}>{heldInWords(envelope.balances, money.main, money.units)}</Text>
      )}
      {goalAmount && goalCurrency ? (
        <>
          <Text style={styles.envelopeGoal}>
            Goal: {formatBalances({ [goalCurrency]: goalAmount }, money.units)}
            {reached === null ? '' : ` • ${Math.floor(reached)}%`}
          </Text>
          <View style={styles.goalTrack}>
            <View style={[styles.goalReached, { width: `${Math.max(0, Math.min(100, reached ?? 0))}%` }]} />
          </View>
        </>
      ) : null}
    </>
  );
  if (!onEdit) return <View style={styles.envelope} testID={`finance-envelope-${envelope.id}`}>{inside}</View>;
  return (
    <Pressable style={({ pressed }) => [styles.envelope, pressed && styles.faint]} testID={`finance-envelope-${envelope.id}`} accessibilityRole="button" accessibilityHint={`Edits ${name}`} onPress={onEdit}>
      {inside}
    </Pressable>
  );
}

/**
 * What has happened to the money, the latest first, and more of it when asked, each with what was held after it: by the
 * envelope that is chosen, or by all of the person's. `ledger`, `names` and `withdrawals` are as read, and `envelopes` those in use.
 */
function Transactions({ person, ledger, names, envelopes, withdrawals, money, nameOf, today }) {
  const { styles } = useLook();
  const [envelopeId, setEnvelopeId] = useState(EVERY_ENVELOPE);
  const [currency, setCurrency] = useState(EVERY_CURRENCY);
  const [shown, setShown] = useState(AT_A_TIME);
  // One person's can be looked at by themselves, those that were deleted last.
  const theirs = useMemo(
    () => names.data.filter(({ familyMemberId }) => !person || familyMemberId === person.id).sort((left, right) => Number(left.isArchived) - Number(right.isArchived) || left.name.localeCompare(right.name)),
    [names.data, person]
  );
  const isOne = theirs.some(({ id }) => id === envelopeId);
  const inSight = useMemo(() => new Set(isOne ? [envelopeId] : theirs.map(({ id }) => id)), [envelopeId, isOne, theirs]);
  // What the whole family has between them is nobody's balance.
  const after = useMemo(() => (person ? balancesAfter(ledger.data, inSight, totalBalances(envelopes.filter(({ id }) => inSight.has(id)))) : new Map()), [envelopes, inSight, ledger.data, person]);
  const asked = useMemo(() => new Map(withdrawals.map((withdrawal) => [withdrawal.id, withdrawal])), [withdrawals]);
  const lines = useMemo(() => ledgerLines(ledger.data, names.data, nameOf, person?.id, inSight), [inSight, ledger.data, nameOf, names.data, person?.id]);
  const currencies = useMemo(() => Array.from(new Set(lines.map((line) => line.currency).filter(Boolean))).sort(), [lines]);
  // One that nothing here is in, as after going to someone else, is no filter.
  const only = currencies.includes(currency) ? currency : EVERY_CURRENCY;
  const chosen = only === EVERY_CURRENCY ? lines : lines.filter((line) => line.currency === only);
  const latest = chosen.slice(0, shown);
  const error = ledger.error || names.error;

  return (
    <Panel title="Recent Transactions" meta={latest.length > 0 ? `${person ? person.name : 'Family'} • latest ${latest.length}` : person ? person.name : 'Family'}>
      {person && theirs.length > 1 ? (
        <Chips
          testID="finance-envelope-filter"
          options={[{ value: EVERY_ENVELOPE, label: 'All envelopes' }, ...theirs.map(({ id, name, isArchived }) => ({ value: id, label: `${name || 'Untitled envelope'}${isArchived ? ' (deleted)' : ''}` }))]}
          chosen={isOne ? envelopeId : EVERY_ENVELOPE}
          onChoose={setEnvelopeId}
        />
      ) : null}
      {currencies.length > 1 ? (
        <Chips testID="finance-filter" options={[{ value: EVERY_CURRENCY, label: 'All' }, ...currencies.map((code) => ({ value: code, label: code }))]} chosen={only} onChoose={setCurrency} />
      ) : null}
      {error ? <Text style={styles.error}>{error.message}</Text>
        : ledger.isLoading || names.isLoading ? <Text style={styles.text}>Loading transactions…</Text>
        : latest.length === 0 ? <Text style={styles.text}>No transactions yet.</Text>
        : (
          <View style={styles.cards}>
            {latest.map((line) => (
              <View key={line.id} style={styles.entry} testID={`finance-entry-${line.id}`}>
                <View style={styles.entryTop}>
                  <Text style={styles.entryTitle}>{line.title}</Text>
                  {line.amount === null ? null : (
                    <Text style={[styles.entryAmount, styles[line.tone]]}>
                      {line.tone === 'positive' ? '+' : line.tone === 'negative' ? '−' : ''}
                      {formatBalances({ [line.currency]: Math.abs(line.amount) }, money.units)}
                    </Text>
                  )}
                </View>
                <View style={styles.entryTop}>
                  <Text style={[styles.hint, styles.fills]}>{momentName(line.createdAt, 'short', { today })} • {line.where}</Text>
                  {line.amount === null || !after.has(line.id) ? null : (
                    <Text style={[styles.hint, styles.entryAfter]} testID={`finance-after-${line.id}`}>
                      {isOne ? 'Balance' : 'Total'} {formatBalances({ [line.currency]: heldIn({ balances: { [line.currency]: after.get(line.id) } }, line.currency, money.units) }, money.units)}
                    </Text>
                  )}
                </View>
                {line.description ? <Text style={styles.hint}>{line.description}</Text> : null}
                {asked.has(line.id) ? <Text style={[styles.hint, asked.get(line.id).outcome === null && styles.waitingText]}>{outcomeInWords(asked.get(line.id), nameOf)}</Text> : null}
              </View>
            ))}
          </View>
        )}
      {chosen.length > latest.length ? (
        <Pressable testID="finance-older" accessibilityRole="button" onPress={() => setShown((count) => count + AT_A_TIME)} hitSlop={6} style={styles.older}>
          <Text style={styles.olderText}>Show older</Text>
        </Pressable>
      ) : null}
    </Panel>
  );
}

export function Finance() {
  const { family, frozen, member: currentUser, principal } = useSession();
  const { openHousehold } = useCheckingOff();
  const { colors, styles } = useLook();
  const isParent = principal.type === 'parent';
  const { today } = useFamilyDay();

  // Whose money it is showing is in the page's address, which logging in as someone else leaves as it was.
  const askedFor = single(useLocalSearchParams().memberId);
  const people = useMemo(() => family.map((person) => ({ ...person, name: memberName(family, person.id) })), [family]);
  const person = people.find(({ id }) => id === askedFor) ?? null;
  const view = (id) => router.setParams({ memberId: id });
  const shownPeople = person ? [person] : people;
  const nameOf = useMemo(() => {
    const names = new Map(people.map(({ id, name }) => [id, name]));
    return (id) => names.get(id) ?? '';
  }, [people]);

  const envelopesRead = useEnvelopes();
  const currenciesRead = useCurrencies();
  const paydays = usePaydayVersions();
  const envelopes = envelopesRead.data;
  const currencies = currenciesRead.data;
  const { data: units } = useUnitDefinitions();
  const { data: rates } = useExchangeRates();
  // Nothing is said of the money until it is known: not that there is none, nor that nobody is paid.
  const isLoading = envelopesRead.isLoading || currenciesRead.isLoading || paydays.isLoading;
  const error = envelopesRead.error || currenciesRead.error || paydays.error;
  const awaited = useAwaitedEnvelopes();
  // Read here and not where they are drawn, so that going from one person to another reads nothing again.
  const ledger = useLedger();
  const names = useEnvelopeNames();
  const { data: withdrawals } = useWithdrawals();
  const waiting = waitingFor(withdrawals, person?.id);
  const money = useMemo(() => ({ main: currencies.main, choices: currencies.choices, currencies: currencies.money, units }), [currencies, units]);

  const inSight = useMemo(() => (person ? envelopes.filter(isOf(person.id)) : envelopes), [envelopes, person]);
  const balances = useMemo(() => totalBalances(inSight), [inSight]);
  // In the currency their total was last looked at in on the web, if the family still uses it.
  const lastLookedAt = person?.lastDisplayCurrency?.toUpperCase();
  const total = useTotal(balances, money.currencies.includes(lastLookedAt) ? lastLookedAt : money.main, units);

  // Which sheet is open, on whose money, and on which envelope.
  const [open, setOpen] = useState(null);
  const close = () => setOpen(null);
  const may = (kind, id) => isParent || (SELF_SERVE.has(kind) && Boolean(currentUser) && currentUser.id === id);

  async function start({ kind, label }) {
    // A kid's own money is the only money they can move.
    const isTheirOwn = !isParent && currentUser && SELF_SERVE.has(kind);
    const owner = isTheirOwn ? people.find(({ id }) => id === currentUser.id) : person ?? people.find(({ id }) => id === currentUser?.id);
    if (!owner) {
      Alert.alert('Choose a member', 'Choose a family member at the top first, so it is clear whose envelopes this is about.');
      return;
    }
    if (owner.id !== person?.id) view(owner.id);
    if (!may(kind, owner.id)) {
      const who = SELF_SERVE.has(kind) ? `${owner.name} or a parent` : 'a parent';
      if (await confirm(`Log in as ${who}`, `${label} is for ${who} to do.`, 'Log in')) openHousehold();
      return;
    }
    const mine = envelopes.filter(isOf(owner.id));
    if (kind !== 'add-envelope' && mine.length === 0) {
      Alert.alert('No envelopes yet', `Add an envelope for ${owner.name} first.`);
      return;
    }
    if (kind === 'transfer' && envelopes.length < 2) {
      Alert.alert('Nowhere to transfer to', 'Add another envelope first.');
      return;
    }
    setOpen({ kind, ownerId: owner.id });
  }

  const owner = open && people.find(({ id }) => id === open.ownerId);
  const Form = open && ACTIONS.find(({ kind }) => kind === open.kind).Form;

  return (
    <>
      <ScreenScaffold
        title="Finance"
        subtitle="Envelopes, balances, and transactions."
        accent={colors.accentFinance}
        headerMode="compact"
        headerAction={<SyncState />}
        statusChips={[isParent ? { label: 'Parent mode', tone: 'accent' } : { label: currentUser ? 'Kid mode' : 'Not logged in' }]}
      >
        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          <View style={styles.hero} testID="finance-overview">
            <View>
              <Text style={styles.heroEyebrow}>Allowance Overview</Text>
              <Text style={styles.heroTitle}>{person ? person.name : 'Family totals'}</Text>
              <Text style={styles.heroSub}>
                {person ? '' : `${people.length} ${people.length === 1 ? 'member' : 'members'} • `}
                {countOfEnvelopes(inSight.length)}
                {currentUser ? ` • viewing as ${memberName(family, currentUser.id)}` : ''}
              </Text>
              {isLoading ? null : <Text style={styles.heroBalances}>{heldInWords(balances, money.main, units)}</Text>}
              {total && !isLoading ? <Text style={styles.heroTotal}>{total}</Text> : null}
            </View>
            <View style={styles.heroBadge}>
              <Text style={styles.heroBadgeText}>{isParent ? 'Parent Actions Ready' : currentUser ? 'Kid Self-Serve Mode' : 'Read-only Mode'}</Text>
            </View>
          </View>

          {error ? <Text style={styles.error}>{error.message}</Text> : null}

          <Panel title="Members" meta="Tap to filter balances and transactions">
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {[{ id: undefined, name: 'All' }, ...people].map(({ id, name }) => {
                const isChosen = id === person?.id;
                return (
                  <Pressable
                    key={id ?? 'all'}
                    testID={`finance-member-filter-${id ?? 'all'}`}
                    accessibilityRole="button"
                    accessibilityLabel={id ? `Show finance for ${name}` : 'Show family finance for all members'}
                    accessibilityState={{ selected: isChosen }}
                    onPress={() => view(id)}
                    style={[styles.chip, isChosen && styles.chipChosen]}
                  >
                    <Text style={[styles.chipText, isChosen && styles.chipTextChosen]}>{name}</Text>
                    {id ? <Text style={[styles.chipMeta, isChosen && styles.chipTextChosen]}>{envelopes.filter(isOf(id)).length} env</Text> : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </Panel>

          <Panel title="Actions" meta={isParent ? 'All actions available' : currentUser ? 'Some need a parent login' : 'Log in to use these'}>
            {person ? (
              <View style={styles.card}>
                <Text style={styles.scopeTitle}>{person.name}</Text>
                {isLoading ? null : <Text style={styles.scopeMeta}>{countOfEnvelopes(inSight.length)} • {heldInWords(balances, money.main, units)}</Text>}
              </View>
            ) : (
              <Text style={styles.text}>Select a family member above to create envelopes and move funds.</Text>
            )}
            {frozen ? <Text style={styles.warning}>Changes are paused on the family server.</Text> : null}
            <View style={styles.actions}>
              {ACTIONS.map((action) => {
                const isLocked = !isParent && !(currentUser && SELF_SERVE.has(action.kind));
                const isFirst = action.kind === 'add-envelope';
                return (
                  <Pressable
                    key={action.kind}
                    testID={`finance-open-${action.kind}`}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: frozen }}
                    accessibilityHint={isLocked ? 'Needs a login' : undefined}
                    disabled={frozen}
                    onPress={() => void start(action)}
                    style={[styles.action, isFirst && styles.actionPrimary, isLocked && styles.actionLocked, frozen && styles.faint]}
                  >
                    <Text style={[styles.actionText, isFirst && styles.actionTextPrimary, isLocked && styles.actionTextLocked]}>{action.label}</Text>
                  </Pressable>
                );
              })}
            </View>
            {person && !isLoading && inSight.length === 0 ? <Text style={styles.hint}>Add an envelope first, usually “Savings”. Then money can go in and out of it.</Text> : null}
          </Panel>

          {waiting.length > 0 ? (
            <Panel title="Waiting for a Parent" meta={waiting.length === 1 ? '1 withdrawal' : `${waiting.length} withdrawals`}>
              <WithdrawalList withdrawals={waiting} namesThem={!person} />
            </Panel>
          ) : null}

          <Panel title="Allowance Settings" meta={person ? person.name : 'Everyone'}>
            {isLoading ? null : (
              <View style={styles.cards}>
                {shownPeople.map((each) => (
                  <Allowance key={each.id} person={each} envelopes={envelopes.filter(isOf(each.id))} money={money} versions={paydays.data} today={today} />
                ))}
              </View>
            )}
          </Panel>

          <Panel title="Envelopes" meta={`${inSight.length} total`}>
            {isLoading ? <Text style={styles.text}>Loading envelopes…</Text> : inSight.length === 0 ? <Text style={styles.text}>No envelopes yet.</Text> : (
              <View style={styles.sections}>
                {shownPeople.map((each) => {
                  const theirs = envelopes.filter(isOf(each.id));
                  return (
                    <View key={each.id} style={styles.cards}>
                      <View style={styles.sectionTop}>
                        <Text style={styles.scopeTitle}>{each.name}</Text>
                        <Text style={styles.sectionMeta}>{countOfEnvelopes(theirs.length)}</Text>
                      </View>
                      {theirs.length === 0 ? <Text style={styles.empty}>No envelopes</Text> : theirs.map((envelope) => (
                        <Envelope
                          key={envelope.id}
                          envelope={envelope}
                          money={money}
                          rates={rates}
                          isAwaited={awaited.has(envelope.id)}
                          onEdit={!frozen && may('add-envelope', each.id) ? () => setOpen({ kind: 'add-envelope', ownerId: each.id, envelope }) : undefined}
                        />
                      ))}
                    </View>
                  );
                })}
              </View>
            )}
          </Panel>

          <Transactions key={person?.id ?? 'all'} person={person} ledger={ledger} names={names} envelopes={envelopes} withdrawals={withdrawals} money={money} nameOf={nameOf} today={today} />
        </ScrollView>
      </ScreenScaffold>
      {owner ? <Form owner={owner} needsParent={!isParent} people={people} envelopes={envelopes} envelope={open.envelope} money={money} awaited={awaited} onClose={close} /> : null}
    </>
  );
}
