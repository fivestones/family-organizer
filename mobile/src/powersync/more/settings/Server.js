import React, { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { getServerUrl, setServerUrl } from '../../../lib/server-url';
import { useDeviceSession } from '../../../providers/DeviceSessionProvider';
import { Button } from '../../tasks/pieces';
import { Section, useMoreStyles } from '../pieces';

const TEST_WAIT_MS = 8000;

/** Whether the family's server answers. It needs no login for that. */
async function answers(server) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TEST_WAIT_MS);
  try {
    return (await fetch(`${server}/api/health`, { cache: 'no-store', signal: controller.signal })).ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

/** Which server this device gets the family's data from. On another it has to be activated again. */
export function Server() {
  const { colors, styles } = useMoreStyles();
  const { clearDeviceSession } = useDeviceSession();
  const server = getServerUrl();
  const [typed, setTyped] = useState(null);
  const [test, setTest] = useState(null);

  async function check() {
    setTest('testing');
    setTest((await answers(server)) ? 'ok' : 'failed');
  }

  async function save() {
    await setServerUrl(typed);
    await clearDeviceSession();
  }

  return (
    <Section title="Family Server" about="Where this device gets the family’s data.">
      {typed === null ? (
        <>
          <Text style={styles.label} selectable>{server}</Text>
          <View style={styles.line}>
            <Button label={test === 'testing' ? 'Testing…' : 'Test Connection'} disabled={test === 'testing'} onPress={() => void check()} />
            <Button label="Change Server" onPress={() => { setTest(null); setTyped(server || ''); }} />
          </View>
          {test === 'ok' ? <Text style={[styles.body, { color: colors.success, fontWeight: '700' }]}>The server answers.</Text> : null}
          {test === 'failed' ? <Text style={styles.error}>The server could not be reached.</Text> : null}
        </>
      ) : (
        <>
          <TextInput
            testID="settings-server-url-input"
            accessibilityLabel="Server address"
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
            keyboardType="url"
            placeholder="https://family.example.com"
            placeholderTextColor={colors.inkMuted}
            value={typed}
            onChangeText={setTyped}
            style={styles.input}
          />
          <Text style={styles.body}>This device will need that server’s access key before anyone can use it again.</Text>
          <View style={styles.line}>
            <Button label="Cancel" onPress={() => setTyped(null)} />
            <Button kind="primary" label="Save and Reconnect" disabled={!typed.trim() || typed.trim() === server} onPress={() => void save()} />
          </View>
        </>
      )}
    </Section>
  );
}
