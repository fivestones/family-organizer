import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet, Platform, ScrollView } from 'react-native';
import { router } from 'expo-router';
import Constants from 'expo-constants';
import { ScreenScaffold } from '../src/components/ScreenScaffold';
import { radii, spacing, withAlpha } from '../src/theme/tokens';
import { mobileDeviceActivate } from '../src/lib/api-client';
import { getServerUrl, setServerUrl } from '../src/lib/server-url';
import { useAppSession } from '../src/providers/AppProviders';
import { useAppTheme } from '../src/theme/ThemeProvider';
import { useBootstrap } from './_layout';

function normalizeUrl(raw) {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return withProtocol.replace(/\/+$/, '');
}

export default function ActivateScreen() {
  const { completeActivation, activationRequired, activationIssue, clearActivationIssue, isBootstrapping } = useAppSession();
  const { rebootstrap, bootstrapError } = useBootstrap();
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const [serverUrl, setServerUrlState] = useState(() => getServerUrl() || '');
  const [submitting, setSubmitting] = useState(false);

  // After rebootstrap remounts the tree, Expo Router stays on /activate.
  // Redirect away as soon as activation is complete. The lock flow handles
  // Instant readiness with loading + retry behavior.
  useEffect(() => {
    if (!isBootstrapping && !activationRequired && !bootstrapError && !submitting) {
      router.replace('/lock');
    }
  }, [isBootstrapping, activationRequired, bootstrapError, submitting]);
  const [accessKey, setAccessKey] = useState('');
  const [error, setError] = useState('');
  const [urlStatus, setUrlStatus] = useState('');

  async function handleTestConnection() {
    const testUrl = normalizeUrl(serverUrl);
    if (!testUrl) {
      setUrlStatus('error');
      return;
    }
    setUrlStatus('testing');
    try {
      await fetch(`${testUrl}/api/mobile/device-activate`, { method: 'HEAD' });
      setUrlStatus('ok');
    } catch {
      setUrlStatus('error');
    }
  }

  async function handleActivate() {
    setSubmitting(true);
    setError('');
    try {
      await setServerUrl(serverUrl);
      const result = await mobileDeviceActivate({
        accessKey: accessKey.trim(),
        platform: 'ios',
        deviceName: Constants.deviceName || 'iPhone',
        appVersion: Constants.expoConfig?.version,
      });
      await completeActivation(result.deviceSessionToken);
      // Reload the server's backend choice before opening any household screens.
      await rebootstrap({ resetDb: true });
    } catch (e) {
      setError(e?.message || 'Activation failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ScreenScaffold
      title={Platform.isPad ? 'Activate this iPad' : 'Activate this iPhone'}
      subtitle="Enter the server address and device key to connect to your family organizer."
      accent={colors.accentChores}
    >
      <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled">
      <View style={styles.panel}>
        {activationIssue ? (
          <View style={styles.issueCard}>
            <Text style={styles.issueTitle}>Re-activation required</Text>
            <Text style={styles.issueBody}>{activationIssue.message}</Text>
            <Text style={styles.issueMeta}>
              Code: {activationIssue.code} | Source: {activationIssue.source}
            </Text>
            {activationIssue.details ? (
              <Text style={styles.issueDetail} numberOfLines={2}>
                Detail: {activationIssue.details}
              </Text>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Dismiss activation issue details"
              style={styles.issueDismiss}
              onPress={clearActivationIssue}
            >
              <Text style={styles.issueDismissText}>Dismiss</Text>
            </Pressable>
          </View>
        ) : null}

        <Text style={styles.label}>Server URL</Text>
        <View style={styles.urlRow}>
          <TextInput
            testID="server-url-input"
            accessibilityLabel="Server URL"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            value={serverUrl}
            onChangeText={(text) => {
              setServerUrlState(text);
              setUrlStatus('');
            }}
            placeholder="https://your-server.example.com"
            placeholderTextColor={colors.inkMuted}
            style={[styles.input, { flex: 1 }]}
          />
          <Pressable
            testID="test-connection-button"
            accessibilityRole="button"
            accessibilityLabel="Test connection to server"
            style={styles.testButton}
            onPress={handleTestConnection}
            disabled={urlStatus === 'testing' || !serverUrl.trim()}
          >
            <Text style={styles.testButtonText}>
              {urlStatus === 'testing' ? 'Testing…' : 'Test'}
            </Text>
          </Pressable>
        </View>
        {urlStatus === 'ok' && (
          <Text style={styles.urlOk}>Server reachable</Text>
        )}
        {urlStatus === 'error' && (
          <Text style={styles.urlError}>Could not reach server</Text>
        )}

        <View style={styles.divider} />

        <Text style={styles.label}>Device Access Key</Text>
        <TextInput
          testID="activation-key-input"
          accessibilityLabel="Device access key"
          secureTextEntry
          textContentType="oneTimeCode"
          autoCapitalize="none"
          autoCorrect={false}
          value={accessKey}
          onChangeText={setAccessKey}
          placeholder="Enter activation key"
          placeholderTextColor={colors.inkMuted}
          style={styles.input}
        />
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <Pressable
          testID="activate-device-button"
          accessibilityRole="button"
          accessibilityLabel={submitting ? 'Activating device' : 'Activate device'}
          disabled={submitting || !accessKey.trim() || !serverUrl.trim()}
          style={[styles.button, (!accessKey.trim() || !serverUrl.trim() || submitting) && styles.buttonDisabled]}
          onPress={handleActivate}
        >
          <Text style={styles.buttonText}>{submitting ? 'Activating…' : 'Activate Device'}</Text>
        </Pressable>
      </View>
      </ScrollView>
    </ScreenScaffold>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
  panel: {
    backgroundColor: colors.panelElevated,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.md,
    padding: spacing.lg,
    gap: spacing.md,
  },
  issueCard: {
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: withAlpha(colors.danger, 0.35),
    backgroundColor: withAlpha(colors.danger, 0.08),
    padding: spacing.md,
    gap: spacing.xs,
  },
  issueTitle: {
    color: colors.danger,
    fontWeight: '800',
  },
  issueBody: {
    color: colors.ink,
    lineHeight: 19,
  },
  issueMeta: {
    color: colors.inkMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  issueDetail: {
    color: colors.inkMuted,
    fontSize: 12,
  },
  issueDismiss: {
    alignSelf: 'flex-start',
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: withAlpha(colors.danger, 0.25),
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
  },
  issueDismissText: {
    color: colors.danger,
    fontWeight: '700',
    fontSize: 12,
  },
  label: { fontWeight: '700', color: colors.ink },
  input: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    backgroundColor: colors.panelElevated,
    color: colors.ink,
  },
  urlRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'center',
  },
  testButton: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radii.sm,
    backgroundColor: colors.panelElevated,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  testButtonText: {
    color: colors.ink,
    fontWeight: '700',
  },
  urlOk: {
    color: colors.success,
    fontWeight: '600',
    fontSize: 13,
  },
  urlError: {
    color: colors.danger,
    fontWeight: '600',
    fontSize: 13,
  },
  divider: {
    height: 1,
    backgroundColor: colors.line,
    marginVertical: spacing.xs,
  },
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: radii.sm,
    backgroundColor: colors.accentChores,
  },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { color: colors.onAccent, fontWeight: '700' },
  error: { color: colors.danger, fontWeight: '600' },
  });
