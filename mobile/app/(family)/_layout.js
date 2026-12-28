import { Stack } from 'expo-router';
import { guardedScreen } from '../../src/powersync/Guard';
import { useAppTheme } from '../../src/theme/ThemeProvider';

// The family's pages. Their address leaves out the folder's name: /chores, not /(family)/chores. PowerSyncHome is
// around them.
export default function FamilyLayout() {
  const { colors } = useAppTheme();
  return (
    <Stack initialRouteName="(tabs)" screenLayout={guardedScreen} screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: 'fade' }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="countdown" />
      {/* Over whatever it was opened from, which stays as it was. */}
      <Stack.Screen name="about" options={{ animation: 'slide_from_bottom', gestureDirection: 'vertical' }} />
    </Stack>
  );
}
