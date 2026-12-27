import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { formatDateWithRelative, formatDurationMs, pollReasonLabel, runTriggerLabel, summaryOf } from '../../../../../lib/apple-sync-status';
import { askServer } from '../../../../../packages/data/src/powersync/server';
import { Field, Words } from '../../finance/fields';
import { FormSheet } from '../../finance/FormSheet';
import { useGoing } from '../../messages/going';
import { useSession } from '../../session';
import { Button, Pill } from '../../tasks/pieces';
import { Facts, Section, useMoreStyles } from '../pieces';

const PATH = '/api/calendar-sync/apple';
const REFRESH_MS = 15_000;
// The server asks Apple before it answers these, and for every event when it rewrites them.
const WAIT_MS = 120_000;
const TONES = { quiet: undefined, waiting: 'warning', busy: 'accent', bad: 'danger', good: 'success' };

/** What a sync did, in a sentence. */
function resultInWords(result) {
  if (result.skipped) return 'Nothing had changed.';
  const counts = [[result.eventsCreated, 'added'], [result.eventsUpdated, 'changed'], [result.eventsMarkedDeleted, 'removed']];
  return `${counts.map(([count, what]) => `${Number(count || 0)} ${what}`).join(', ')}.${result.errorMessage ? ` ${result.errorMessage}` : ''}`;
}

/** Bringing events in from Apple Calendar, which the server does: the account, which calendars, and how it is going. */
export function AppleCalendar() {
  const { colors, styles } = useMoreStyles();
  const { frozen, snapshot } = useSession();
  const { device } = snapshot;
  const [status, setStatus] = useState(null);
  const [problem, setProblem] = useState('');
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(null);
  const [isConnecting, setConnecting] = useState(false);
  // Which calendars were pressed, until the server says the same.
  const [chosen, setChosen] = useState(null);

  const load = useCallback(async () => setStatus(await askServer(device, `${PATH}/status`)), [device]);
  useEffect(() => {
    let stopped = false;
    const refresh = (isFirst) => load().then(() => { if (!stopped) setProblem(''); }, (error) => { if (!stopped && isFirst) setProblem(error?.message || 'Try again in a moment.'); });
    void refresh(true);
    const timer = setInterval(() => void refresh(false), REFRESH_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [load]);

  async function run(what, action) {
    setBusy(what);
    setProblem('');
    setSaid('');
    try {
      await action();
    } catch (error) {
      setProblem(error?.message || 'Try again in a moment.');
    } finally {
      setBusy(null);
    }
  }

  const sync = (trigger) => run(trigger, async () => {
    const result = await askServer(device, `${PATH}/run`, { method: 'POST', body: { accountId: status.account.id, trigger }, waitMs: WAIT_MS });
    setSaid(resultInWords(result));
    await load();
  });

  const calendars = useMemo(() => {
    const byId = new Map((status?.calendars ?? []).filter(({ remoteCalendarId }) => remoteCalendarId).map((calendar) => [calendar.remoteCalendarId, calendar]));
    return Array.from(byId.values()).sort((left, right) => Number(right.isEnabled) - Number(left.isEnabled) || String(left.displayName || '').localeCompare(String(right.displayName || '')));
  }, [status?.calendars]);
  const imported = chosen ?? calendars.filter(({ isEnabled }) => isEnabled).map(({ remoteCalendarId }) => remoteCalendarId);

  function toggle(calendarId) {
    const next = imported.includes(calendarId) ? imported.filter((id) => id !== calendarId) : [...imported, calendarId];
    setChosen(next);
    void run('calendars', async () => {
      try {
        await askServer(device, `${PATH}/settings`, { method: 'POST', body: { accountId: status.account.id, selectedCalendarIds: next, enabled: true } });
        await load();
      } finally {
        setChosen(null);
      }
    });
  }

  const summary = summaryOf(status, { isWorking: busy === 'manual' || busy === 'repair' });
  const isHeld = Boolean(busy) || frozen;
  const { account, lastRun, polling } = status ?? {};

  return (
    <>
      <Section title="Apple Calendar Sync" about="Brings events from Apple calendars into the family’s calendar." testID="settings-apple" action={status ? <Pill label={summary.label} tone={TONES[summary.tone]} /> : null}>
        {!status && !problem ? <Text style={styles.body}>Loading…</Text> : null}
        {status ? (
          <>
            <Text style={styles.body}>{status.configured ? `Connected as ${account?.username || 'an Apple account'}. ` : ''}{summary.body}</Text>
            {status.configured ? (
              <Facts
                facts={[
                  ['Last successful sync', formatDateWithRelative(account?.lastSuccessfulSyncAt)],
                  ['Last check', formatDateWithRelative(polling?.lastSuccessfulPollAt)],
                  ['Next check', formatDateWithRelative(polling?.nextPollAt)],
                  ['How often', `${pollReasonLabel(polling?.pollReason)}${polling?.pollIntervalMs ? `, every ${formatDurationMs(polling.pollIntervalMs)}` : ''}`],
                  ...(lastRun ? [['Last run', `${runTriggerLabel(lastRun.trigger)}${lastRun.finishedAt ? `, ${formatDateWithRelative(lastRun.finishedAt)}` : ''}`]] : []),
                ]}
              />
            ) : null}
            <View style={styles.line}>
              {status.configured ? (
                <>
                  <Button kind="primary" label={busy === 'manual' ? 'Syncing…' : 'Sync Now'} disabled={isHeld} onPress={() => void sync('manual')} />
                  <Button label={busy === 'repair' ? 'Syncing…' : 'Sync and Rewrite'} disabled={isHeld} onPress={() => void sync('repair')} />
                </>
              ) : null}
              <Button kind={status.configured ? undefined : 'primary'} label={status.configured ? 'Update Password' : 'Connect'} disabled={isHeld} onPress={() => setConnecting(true)} />
            </View>
            {status.configured ? <Text style={styles.meta}>Sync and Rewrite reads every event again and puts right any that are wrong here.</Text> : null}
          </>
        ) : null}
        {said ? <Text style={[styles.body, { color: colors.success, fontWeight: '700' }]}>{said}</Text> : null}
        {problem ? <Text style={styles.error}>{problem}</Text> : null}
        {status?.configured && calendars.length > 0 ? (
          <>
            <Text style={styles.label}>Calendars to bring in</Text>
            {calendars.map((calendar) => {
              const isOn = imported.includes(calendar.remoteCalendarId);
              return (
                <Pressable
                  key={calendar.remoteCalendarId}
                  accessibilityRole="checkbox"
                  accessibilityLabel={calendar.displayName}
                  accessibilityState={{ checked: isOn, disabled: isHeld }}
                  disabled={isHeld}
                  onPress={() => toggle(calendar.remoteCalendarId)}
                  style={[styles.fact, { justifyContent: 'flex-start', alignItems: 'center', minHeight: 40 }]}
                >
                  <Ionicons name={isOn ? 'checkbox' : 'square-outline'} size={22} color={isOn ? colors.accentMore : colors.inkMuted} />
                  <Text style={[styles.label, styles.copy]}>{calendar.displayName}</Text>
                </Pressable>
              );
            })}
          </>
        ) : null}
      </Section>
      {isConnecting ? <ConnectForm device={device} account={account} onConnected={load} onClose={() => setConnecting(false)} /> : null}
    </>
  );
}

function ConnectForm({ device, account, onConnected, onClose }) {
  const { styles } = useMoreStyles();
  const sheet = useGoing(onClose);
  const [username, setUsername] = useState(account?.username ?? '');
  const [password, setPassword] = useState('');
  const reason = !username.trim() ? 'Enter the Apple Account’s email address' : !password.trim() ? 'Enter its app-specific password' : null;
  const connect = async () => {
    await askServer(device, `${PATH}/connect`, { method: 'POST', body: { username: username.trim(), appSpecificPassword: password.trim(), accountLabel: account?.accountLabel || 'Apple Calendar' }, waitMs: WAIT_MS });
    await onConnected().catch(() => undefined);
  };
  return (
    <FormSheet name="apple" sheet={sheet} title="Apple Calendar" about="Only the family’s server keeps this" submitLabel="Connect" savingLabel="Asking Apple…" reason={reason} onSubmit={connect}>
      <Field label="Apple Account email">
        <Words testID="apple-username" accessibilityLabel="Apple Account email" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" placeholder="parent@example.com" value={username} onChangeText={setUsername} />
      </Field>
      <Field label="App-specific password">
        <Words testID="apple-password" accessibilityLabel="App-specific password" autoCapitalize="none" autoCorrect={false} secureTextEntry textContentType="oneTimeCode" placeholder="xxxx-xxxx-xxxx-xxxx" value={password} onChangeText={setPassword} />
      </Field>
      <Text style={styles.body}>It is made at account.apple.com, under Sign-In and Security, and is not the account’s own password.</Text>
    </FormSheet>
  );
}
