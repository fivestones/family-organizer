import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { AppProviders } from '../src/providers/AppProviders';
import { recordDiagnostic } from '../src/lib/diagnostics';
import { ThemeProvider, useAppTheme } from '../src/theme/ThemeProvider';
import { preloadServerConfig, preloadServerUrl, refreshServerConfig } from '../src/lib/server-url';
import { useDeviceSession } from '../src/providers/DeviceSessionProvider';
import { PowerSyncHome } from '../src/powersync/PowerSyncHome';
import { OLD_ROUTES } from '../src/powersync/old-routes';
import { UPRIGHT } from '../src/powersync/turning';
import { initInstantDb, resetInstantDb } from '../src/lib/instant-db';
import { InstantAppNotice } from '../src/providers/InstantAppNotice';

const BootstrapContext = createContext(null);

export function useBootstrap() {
  return useContext(BootstrapContext);
}

function ServerUrlGate({ children }) {
  const [ready, setReady] = useState(false);
  const [bootstrapError, setBootstrapError] = useState(null);
  // Incrementing the key forces AppProviders to fully remount after re-bootstrap
  const [mountKey, setMountKey] = useState(0);

  const [config, setConfig] = useState(null);
  const runBootstrap = useCallback(async ({ resetDb = false } = {}) => {
    setBootstrapError(null);
    await preloadServerUrl();
    const cached = await preloadServerConfig();
    const apply = async (next) => {
      if (resetDb || next?.backend === 'powersync') resetInstantDb();
      if (next?.instantAppId) {
        await initInstantDb({
          appId: next.instantAppId,
          apiURI: next.instantApiURI,
          websocketURI: next.instantWebsocketURI,
        }, { force: resetDb });
      } else if (next?.backend !== 'powersync') {
        setConfig(null);
        throw new Error('Could not load the mobile server configuration.');
      }
      setConfig(next);
    };

    if (cached && !resetDb) {
      await apply(cached);
      void refreshServerConfig().then(async fresh => {
        if (!fresh || JSON.stringify(fresh) === JSON.stringify(cached)) return;
        await apply(fresh);
        setMountKey(key => key + 1);
      }).catch(error => recordDiagnostic('bootstrap_config_refresh', 'error', { message: error.message }));
    } else {
      await apply(await refreshServerConfig());
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    void runBootstrap()
      .catch((error) => {
        if (!cancelled) {
          console.warn('[ServerUrlGate] Bootstrap failed; continuing with stub providers.', error);
          setBootstrapError(error);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setReady(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [runBootstrap]);

  const rebootstrap = useCallback(async (options = {}) => {
    setReady(false);
    try {
      await runBootstrap(options);
      setMountKey((k) => k + 1);
    } catch (error) {
      console.warn('[ServerUrlGate] Rebootstrap failed.', error);
      setBootstrapError(error);
      throw error;
    } finally {
      setReady(true);
    }
  }, [runBootstrap]);

  if (!ready) {
    return <BootstrapSplash />;
  }

  return (
    <BootstrapContext.Provider value={{ rebootstrap, bootstrapError, config }}>
      <React.Fragment key={mountKey}>{children}</React.Fragment>
    </BootstrapContext.Provider>
  );
}

function BootstrapSplash() {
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
  const { config, rebootstrap } = useBootstrap();
  // The family has moved, or its data was replaced: the app starts over on what the server now says.
  const startAgain = useCallback(() => rebootstrap({ resetDb: true }), [rebootstrap]);
  const { activationRequired, isBootstrapping } = useDeviceSession();

  const screenOptions = {
    headerShown: false,
    contentStyle: { backgroundColor: colors.bg },
    animation: 'fade',
    orientation: UPRIGHT,
  };

  // Each app has its own pages and none of the other's, so an address kept from before the family moved leads nowhere
  // but to the first page of the one it is on. A device is activated on the old page either way.
  if (config?.backend === 'powersync') {
    if (isBootstrapping) return <BootstrapSplash />;
    if (!activationRequired) {
      return (
        <PowerSyncHome config={config} onRestart={startAgain}>
          <Stack screenOptions={screenOptions}>
            <Stack.Screen name="sync" />
            <Stack.Protected guard={false}>
              {OLD_ROUTES.map((name) => <Stack.Screen key={name} name={name} />)}
            </Stack.Protected>
          </Stack>
        </PowerSyncHome>
      );
    }
  }

  const pages = (
    <>
      <StatusBar style="dark" backgroundColor={colors.bg} />
      <Stack screenOptions={screenOptions}>
        <Stack.Protected guard={false}>
          <Stack.Screen name="sync" />
        </Stack.Protected>
      </Stack>
    </>
  );
  // Before the app has a server there is nobody to check in with.
  return config?.instantAppId ? <InstantAppNotice onRestart={startAgain}>{pages}</InstantAppNotice> : pages;
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider>
        <ServerUrlGate>
          <AppProviders>
            <RootNavigator />
          </AppProviders>
        </ServerUrlGate>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
