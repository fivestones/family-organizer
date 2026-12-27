import { Stack } from 'expo-router';
import { guardedScreen } from '../../src/powersync/Guard';
import { useAppTheme } from '../../src/theme/ThemeProvider';

// The pages of the app on PowerSync, at the old app's addresses with /sync before them. PowerSyncHome is around them.
export default function SyncLayout() {
  const { colors } = useAppTheme();
  return (
    <Stack initialRouteName="(tabs)" screenLayout={guardedScreen} screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: 'fade' }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="countdown" />
    </Stack>
  );
}
