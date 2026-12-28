import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { recordDiagnostic } from '../src/lib/diagnostics';
import { ThemeProvider, useAppTheme } from '../src/theme/ThemeProvider';
import { preloadServerConfig, preloadServerUrl, refreshServerConfig } from '../src/lib/server-url';
import { DeviceSessionProvider, useDeviceSession } from '../src/providers/DeviceSessionProvider';
import { NetworkStatusProvider } from '../src/providers/NetworkStatusProvider';
import { CouldNotOpen, PowerSyncHome } from '../src/powersync/PowerSyncHome';
import { UPRIGHT } from '../src/powersync/turning';

const ServerContext = createContext(null);

/** What the family's server says of itself, or `null` before it has been heard from, and `askAgain`, which starts the app over on what it says now. */
export function useServer() {
  return useContext(ServerContext);
}

// What the server last said is kept, so the app opens without waiting for it, and is replaced when it says otherwise.
function ServerGate({ children }) {
  const [ready, setReady] = useState(false);
  const [config, setConfig] = useState(null);
  // Everything inside starts over when this changes.
  const [mountKey, setMountKey] = useState(0);

  useEffect(() => {
    let stopped = false;
    async function open() {
      await preloadServerUrl();
      const kept = await preloadServerConfig();
      const says = kept ?? (await refreshServerConfig());
      if (stopped) return;
      setConfig(says);
      setReady(true);
      if (!kept) return;
      const fresh = await refreshServerConfig();
      if (stopped || !fresh || JSON.stringify(fresh) === JSON.stringify(kept)) return;
      setConfig(fresh);
      setMountKey((key) => key + 1);
    }
    open().catch((error) => {
      recordDiagnostic('server_config', 'error', { message: error?.message });
      if (!stopped) setReady(true);
    });
    return () => {
      stopped = true;
    };
  }, []);

  const askAgain = useCallback(async () => {
    setReady(false);
    try {
      setConfig(await refreshServerConfig());
      setMountKey((key) => key + 1);
    } finally {
      setReady(true);
    }
  }, []);

  const value = useMemo(() => ({ config, askAgain }), [askAgain, config]);
  if (!ready) return <Splash />;
  return (
    <ServerContext.Provider value={value}>
      <React.Fragment key={mountKey}>{children}</React.Fragment>
    </ServerContext.Provider>
  );
}

function Splash() {
  const { colors } = useAppTheme();

  return (
    <>
      <StatusBar style="dark" backgroundColor={colors.bg} />
      <View style={{ flex: 1, backgroundColor: colors.canvasStrong, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 }}>
        <ActivityIndicator size="large" color={colors.canvasText} />
        <Text style={{ color: colors.canvasText, fontSize: 18, fontWeight: '800', textAlign: 'center' }}>Preparing Family Organizer</Text>
        <Text style={{ color: colors.canvasTextMuted, textAlign: 'center', lineHeight: 20 }}>
          Connecting this device to the saved family server.
        </Text>
      </View>
    </>
  );
}

function RootNavigator() {
  const { colors } = useAppTheme();
  const { config, askAgain } = useServer();
  const { activationRequired, isBootstrapping } = useDeviceSession();

  const screenOptions = {
    headerShown: false,
    contentStyle: { backgroundColor: colors.bg },
    animation: 'fade',
    orientation: UPRIGHT,
  };

  if (isBootstrapping) return <Splash />;

  // A device has the activation page or the family's pages, never both, so an address kept from the one leads to the
  // first page of the other.
  if (activationRequired) {
    return (
      <>
        <StatusBar style="dark" backgroundColor={colors.bg} />
        <Stack screenOptions={screenOptions}>
          <Stack.Screen name="activate" />
          <Stack.Screen name="index" />
          <Stack.Protected guard={false}>
            <Stack.Screen name="(family)" />
          </Stack.Protected>
        </Stack>
      </>
    );
  }
  if (!config) return <CouldNotOpen message="Connect to the family server to open Family Organizer." onRetry={askAgain} />;
  return (
    <PowerSyncHome config={config} onRestart={askAgain}>
      <Stack screenOptions={screenOptions}>
        <Stack.Screen name="(family)" />
        <Stack.Protected guard={false}>
          <Stack.Screen name="index" />
          <Stack.Screen name="activate" />
        </Stack.Protected>
      </Stack>
    </PowerSyncHome>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider>
        <ServerGate>
          <DeviceSessionProvider>
            <NetworkStatusProvider>
              <RootNavigator />
            </NetworkStatusProvider>
          </DeviceSessionProvider>
        </ServerGate>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
