import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, Card, PrimaryButton, Screen } from '../src/components';
import { spacing, useAppTheme } from '../src/constants';
import { getAuthErrorMessage, logAuthError } from '../src/features/auth/authError';
import { useAuth } from '../src/features/auth/AuthContext';
import { getProfile, type Profile } from '../src/features/profile/profileService';

type ProfileStatus = 'idle' | 'loading' | 'connected' | 'error';

export default function AccountScreen() {
  const router = useRouter();
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  const { isLoading, session, signOut } = useAuth();
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string>();
  const [profile, setProfile] = useState<Profile>();
  const [profileStatus, setProfileStatus] = useState<ProfileStatus>('idle');
  const currentProfile = profile?.id === session?.user.id ? profile : undefined;

  useFocusEffect(useCallback(() => {
    const userId = session?.user.id;
    let isCurrent = true;

    if (!userId) {
      setProfile(undefined);
      setProfileStatus('idle');
      return () => {
        isCurrent = false;
      };
    }

    setProfile(undefined);
    setProfileStatus('loading');
    void getProfile(userId)
      .then((nextProfile) => {
        if (!isCurrent) return;
        setProfile(nextProfile);
        setProfileStatus('connected');
      })
      .catch(() => {
        if (!isCurrent) return;
        setProfileStatus('error');
      });

    return () => {
      isCurrent = false;
    };
  }, [session?.user.id]));

  async function handleSignOut() {
    if (isSigningOut) return;
    setIsSigningOut(true);
    setErrorMessage(undefined);
    try {
      const { error } = await signOut();
      if (error) {
        logAuthError('sign-out', error);
        setErrorMessage(getAuthErrorMessage(error, 'sign-out'));
        return;
      }
      router.replace('/');
    } catch (error) {
      logAuthError('sign-out', error);
      setErrorMessage(getAuthErrorMessage(error, 'sign-out'));
    } finally {
      setIsSigningOut(false);
    }
  }

  return (
    <Screen style={styles.screen}>
      <View style={styles.header}>
        <Pressable accessibilityLabel="뒤로" accessibilityRole="button" hitSlop={8} onPress={() => router.back()} style={styles.headerButton}>
          <MaterialCommunityIcons name="chevron-left" color={theme.text} size={25} />
        </Pressable>
        <AppText variant="button" style={styles.headerTitle}>계정</AppText>
        <View style={styles.headerButton} />
      </View>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: Math.max(insets.bottom, spacing.xl) }]} showsVerticalScrollIndicator={false}>
        {isLoading ? (
          <View style={styles.loading}><ActivityIndicator color={theme.primary} /><AppText tone="secondary">계정 상태를 확인하고 있어요.</AppText></View>
        ) : session?.user ? (
          <Card style={styles.card}>
            <AppText variant="heading">로그인 중</AppText>
            <AppText selectable style={styles.email}>{session.user.email ?? '이메일 정보 없음'}</AppText>
            {profileStatus === 'connected' && currentProfile ? (
              <Pressable accessibilityLabel="사용자 이름 수정" accessibilityRole="button" onPress={() => router.push('/profile-edit')} style={({ pressed }) => [styles.profileRow, { borderColor: theme.border }, pressed && styles.pressed]}>
                <View style={styles.profileText}>
                  <AppText variant="caption" tone="secondary">이름</AppText>
                  <AppText style={styles.displayName}>{currentProfile.display_name?.trim() || '이름 미설정'}</AppText>
                </View>
                <MaterialCommunityIcons name="chevron-right" color={theme.textSecondary} size={24} />
              </Pressable>
            ) : null}
            <View style={[styles.profileStatus, { borderColor: theme.border }]}>
              <AppText variant="caption" tone="secondary">
                {profileStatus === 'loading'
                  ? '프로필 확인 중...'
                  : profileStatus === 'connected'
                    ? '서버 프로필 연결됨'
                    : '서버 프로필을 확인할 수 없어요.'}
              </AppText>
              {profileStatus === 'connected' && currentProfile ? (
                <AppText variant="caption" tone="secondary">ID {currentProfile.id.slice(0, 8)}...</AppText>
              ) : null}
            </View>

            {errorMessage ? <AppText accessibilityRole="alert" selectable style={{ color: theme.accent }}>{errorMessage}</AppText> : null}
            <PrimaryButton disabled={isSigningOut} label={isSigningOut ? '로그아웃 중...' : '로그아웃'} onPress={() => void handleSignOut()} style={isSigningOut ? styles.disabled : undefined} />
            <Pressable accessibilityRole="button" accessibilityLabel="회원 탈퇴" disabled={isSigningOut} onPress={() => router.push('/delete-account' as Href)} style={{ alignSelf: 'flex-start', paddingVertical: spacing.sm }}><AppText variant="caption" style={{ color: theme.accent }}>회원 탈퇴</AppText></Pressable>
          </Card>
        ) : (
          <Card style={styles.card}>
            <AppText variant="heading">모두의 근무 계정</AppText>
            <AppText tone="secondary">계정에 로그인하면 다른 사람과{`\n`}근무·틈·공동 일정을 공유할 수 있어요.</AppText>
            <View style={styles.actions}>
              <PrimaryButton label="로그인" onPress={() => router.push('/sign-in')} />
              <View style={styles.signUpPrompt}><AppText variant="caption" tone="secondary">아직 계정이 없나요?</AppText><Pressable accessibilityRole="button" onPress={() => router.push('/sign-up')}><AppText variant="button" style={{ color: theme.primary }}>회원가입</AppText></Pressable></View>
            </View>
          </Card>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { paddingBottom: 0, paddingTop: spacing.xs }, header: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', minHeight: 40 }, headerButton: { alignItems: 'center', height: 36, justifyContent: 'center', width: 36 }, headerTitle: { fontSize: 18, lineHeight: 24 }, content: { paddingTop: spacing.xl }, loading: { alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xxl }, card: { gap: spacing.lg }, email: { fontSize: 16, fontWeight: '700' }, profileRow: { alignItems: 'center', borderRadius: 12, borderWidth: 1, flexDirection: 'row', justifyContent: 'space-between', minHeight: 64, paddingHorizontal: spacing.md }, profileText: { gap: 2 }, displayName: { fontSize: 16, fontWeight: '700' }, profileStatus: { borderTopWidth: StyleSheet.hairlineWidth, gap: spacing.xs, paddingTop: spacing.md }, actions: { gap: spacing.lg, paddingTop: spacing.xs }, signUpPrompt: { alignItems: 'center', flexDirection: 'row', gap: spacing.xs, justifyContent: 'center' }, disabled: { opacity: 0.55 }, pressed: { opacity: 0.76 },
});
