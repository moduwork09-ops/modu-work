import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { NotificationProvider } from '../src/features/notifications/NotificationProvider';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { darkTheme, useAppTheme } from '../src/constants';
import { AuthProvider } from '../src/features/auth/AuthContext';
import { useAuth } from '../src/features/auth/AuthContext';
import { ShiftScheduleProvider, useShiftSchedule } from '../src/features/shifts/ShiftScheduleContext';
import { TutorialProvider, useTutorial } from '../src/features/tutorial/TutorialContext';

import { UpdateNoticeHost } from '../src/features/updates/UpdateNoticeHost';

const navigationDarkTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: darkTheme.primary, background: darkTheme.background, card: darkTheme.surface,
    text: darkTheme.text, border: darkTheme.border, notification: darkTheme.accent,
  },
};

export default function RootLayout() {
  const theme = useAppTheme();
  return (
    <ThemeProvider value={theme.isDark ? navigationDarkTheme : DefaultTheme}>
      <StatusBar style={theme.isDark ? 'light' : 'dark'} />
      <AuthProvider>
        <SessionScopedScheduleProvider />
      </AuthProvider>
    </ThemeProvider>
  );
}

function SessionScopedScheduleProvider() {
  const { session } = useAuth();
  const ownerUserId = session?.user.id;
  return <TutorialProvider key={ownerUserId ?? 'signed-out'} ownerUserId={ownerUserId}><ShiftScheduleProvider key={ownerUserId ?? 'signed-out'} ownerUserId={ownerUserId}><NotificationProvider><RootNavigator /></NotificationProvider></ShiftScheduleProvider></TutorialProvider>;
}

function RootNavigator() {
  const theme = useAppTheme();
  const { isLoading: isAuthLoading, session } = useAuth();
  const { hasCompletedSetup, isHydrated } = useShiftSchedule();
  const { completeTutorial, isCompleted: isTutorialCompleted, isLoading: isTutorialLoading } = useTutorial();

  useEffect(() => {
    if (!session || !hasCompletedSetup || isTutorialLoading || isTutorialCompleted) return;
    void completeTutorial().catch(() => {
      // Existing setup-complete users remain unblocked even if this preference cannot be seeded.
    });
  }, [completeTutorial, hasCompletedSetup, isTutorialCompleted, isTutorialLoading, session]);

  if (isAuthLoading || !isHydrated || (Boolean(session) && isTutorialLoading)) {
    return <View style={[styles.loading, { backgroundColor: theme.background }]}><ActivityIndicator color={theme.primary} /></View>;
  }

  return (
    <>
    <Stack initialRouteName="index" screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.background } }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="reset-password" />
      <Stack.Screen name="forgot-password" />
      <Stack.Screen name="update-history" />
      <Stack.Protected guard={!session}>
        <Stack.Screen name="auth" />
        <Stack.Screen name="sign-in" />
        <Stack.Screen name="sign-up" />
      </Stack.Protected>
      <Stack.Protected guard={Boolean(session)}>
        <Stack.Screen name="account" />
        <Stack.Screen name="delete-account" />
        <Stack.Screen name="entitlements" />
        <Stack.Screen name="tutorial" />
        <Stack.Screen name="beta-feedback" />
        <Stack.Screen name="shift-presets/index" />
        <Stack.Screen name="shift-presets/builtin" />
        <Stack.Screen name="shift-presets/search" />
        <Stack.Screen name="shift-presets/receive" />
        <Stack.Screen name="shift-presets/preview" />
        <Stack.Screen name="shift-presets/apply" />
        <Stack.Screen name="shift-presets/share" />
        <Stack.Screen name="together-add" />
        <Stack.Screen name="together-days-off" />
        <Stack.Screen name="together-event-create" />
        <Stack.Screen name="together-event-detail" />
        <Stack.Screen name="together-gap" />
        <Stack.Screen name="together-travel" />
        <Stack.Screen name="together-travel-destinations" />
        <Stack.Screen name="together-group-create" />
        <Stack.Screen name="together-group-detail" />
        <Stack.Screen name="together-group-edit" />
        <Stack.Screen name="together-invite" />
        <Stack.Screen name="together-invite-join" />
        <Stack.Screen name="together-manage" />
        <Stack.Screen name="together-place-search" />
        <Stack.Screen name="together-share-settings" />
      </Stack.Protected>
      <Stack.Protected guard={Boolean(session) && !hasCompletedSetup && isTutorialCompleted}>
        <Stack.Screen name="onboarding/index" />
      </Stack.Protected>
      <Stack.Protected guard={Boolean(session) && hasCompletedSetup}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="life-briefing" />
        <Stack.Screen name="salary" />
        <Stack.Screen name="salary-detail" />
        <Stack.Screen name="salary-settings" />
        <Stack.Screen name="settings" />
        <Stack.Screen name="calendar-settings" />
        <Stack.Screen name="notification-settings" />
        <Stack.Screen name="daily-briefing-settings" />
        <Stack.Screen name="daily/[date]" />
        <Stack.Screen name="rest-rules" />
        <Stack.Screen name="frequent-events" />
        <Stack.Screen name="together-shift-calendar" />
      </Stack.Protected>
    </Stack>
    <UpdateNoticeHost ready={!session || hasCompletedSetup} />
    </>
  );
}

const styles = StyleSheet.create({ loading: { alignItems: 'center', flex: 1, justifyContent: 'center' } });
