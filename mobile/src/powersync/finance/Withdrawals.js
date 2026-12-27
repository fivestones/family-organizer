import React, { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, Text, View } from 'react-native';
import { momentName, requestFinance, useUnitDefinitions, useWithdrawals } from '../../lib/data';
import { amountOf, reasonGiven, waitingFor, withdrawalNotice } from '../../../../lib/withdrawals';
import { NoticeBar, UnderBars } from '../../components/NoticeBar';
import { ModalSheet } from '../calendar/ModalSheet';
import { memberName } from '../names';
import { useSession } from '../session';
import { useFamilyDay } from '../time';
import { ANY_WAY_UP } from '../turning';
import { Words } from './fields';
import { useLook } from './look';

// Withdrawals that kids have made and no parent has said anything to. Every parent has word of them over whichever page
// is open, and they are on the Finance tab, where the kid can take one back.

const useNameOf = () => {
  const { family } = useSession();
  return useMemo(() => (id) => memberName(family, id), [family]);
};

/** The app, under word of what waits for a parent. */
export function WithdrawalsNotice({ children }) {
  const { styles } = useLook();
  const { principal } = useSession();
  const waiting = waitingFor(useWithdrawals({ enabled: principal.type === 'parent' }).data);
  const { data: units } = useUnitDefinitions();
  const nameOf = useNameOf();
  const [isOpen, setIsOpen] = useState(false);
  // Once the last is answered there are none, while the sheet that showed it is still on its way out.
  const shown = useRef([]);
  if (waiting.length > 0) shown.current = waiting;
  const close = () => setIsOpen(false);
  return (
    <>
      <UnderBars
        bars={waiting.length > 0 ? <NoticeBar testID="withdrawals-notice" icon="wallet" text={withdrawalNotice(waiting, nameOf, units)} button={{ label: 'Review', onPress: () => setIsOpen(true) }} /> : null}
      >
        {children}
      </UnderBars>
      <Modal visible={isOpen && waiting.length > 0} transparent animationType="slide" onRequestClose={close} presentationStyle="overFullScreen" supportedOrientations={ANY_WAY_UP}>
        <ModalSheet
          testID="withdrawals"
          onClose={close}
          header={
            <View style={styles.sheetTop}>
              <View style={styles.sheetRow}>
                <Pressable accessibilityRole="button" onPress={close} hitSlop={8} style={styles.sheetSide}>
                  <Text style={styles.cancel}>Not now</Text>
                </Pressable>
                <Text style={styles.sheetTitle} accessibilityRole="header">{shown.current.length === 1 ? 'Withdrawal' : 'Withdrawals'}</Text>
                <View style={styles.sheetSide} />
              </View>
              <Text style={styles.sheetStatus}>Set aside until a parent answers. If you decline, it goes back.</Text>
            </View>
          }
        >
          <WithdrawalList withdrawals={waiting.length > 0 ? waiting : shown.current} namesThem />
        </ModalSheet>
      </Modal>
    </>
  );
}

/** Each with the buttons for whoever is looking. `namesThem` says whose each is. */
export function WithdrawalList({ withdrawals, namesThem = false }) {
  const { styles } = useLook();
  return (
    <View style={styles.cards}>
      {withdrawals.map((withdrawal) => <Waiting key={withdrawal.id} withdrawal={withdrawal} namesThem={namesThem} />)}
    </View>
  );
}

function Waiting({ withdrawal, namesThem }) {
  const { colors, styles } = useLook();
  const { principal, frozen } = useSession();
  const { today } = useFamilyDay();
  const { data: units } = useUnitDefinitions();
  const nameOf = useNameOf();
  const [answering, setAnswering] = useState(null);
  // Declining asks for a word of why first.
  const [isDeclining, setIsDeclining] = useState(false);
  const [note, setNote] = useState('');

  const amount = amountOf(withdrawal, units);
  const reason = reasonGiven(withdrawal);
  const isHeld = frozen || answering !== null;

  async function answer(outcome) {
    setAnswering(outcome);
    try {
      await requestFinance({ operation: 'withdraw-decide', withdrawalId: withdrawal.id, outcome, ...(outcome === 'declined' && note.trim() && { note: note.trim() }) });
      // It stays busy until word of it has come, which takes this away.
    } catch (error) {
      setAnswering(null);
      Alert.alert('Could not save', error?.message || 'Try again in a moment.');
    }
  }

  const button = (outcome, label, look, onPress = () => void answer(outcome)) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${amount} for ${nameOf(withdrawal.memberId)}`}
      accessibilityState={{ disabled: isHeld, busy: answering === outcome }}
      disabled={isHeld}
      onPress={onPress}
      style={[styles.answer, look && styles[look], isHeld && answering !== outcome && styles.faint]}
    >
      {answering === outcome ? <ActivityIndicator size="small" color={look ? colors.onAccent : colors.inkMuted} /> : <Text style={[styles.answerText, look && styles.answerTextStrong]}>{label}</Text>}
    </Pressable>
  );

  return (
    <View style={styles.card} testID={`withdrawal-${withdrawal.id}`}>
      <View style={styles.cardTop}>
        <Text style={styles.cardTitle}>{namesThem ? nameOf(withdrawal.memberId) : reason || 'Withdrawal'}</Text>
        <Text style={styles.cardAmount}>{amount}</Text>
      </View>
      {namesThem && reason ? <Text style={styles.text}>{reason}</Text> : null}
      <Text style={styles.hint}>From {withdrawal.envelopeName} • {momentName(withdrawal.askedAt, 'short', { today })}</Text>
      {isDeclining ? (
        <>
          <Words accessibilityLabel="Why (optional)" placeholder="Why (optional)" autoFocus editable={!isHeld} value={note} onChangeText={setNote} />
          <View style={styles.answers}>
            {button('back', 'Back', null, () => setIsDeclining(false))}
            {button('declined', 'Decline', 'answerDanger')}
          </View>
        </>
      ) : principal.type === 'parent' ? (
        <View style={styles.answers}>
          {button('declined', 'Decline', null, () => setIsDeclining(true))}
          {button('agreed', 'Agree', 'answerStrong')}
        </View>
      ) : principal.familyMemberId === withdrawal.memberId ? (
        <View style={styles.answers}>{button('canceled', 'Take back', null)}</View>
      ) : null}
    </View>
  );
}
