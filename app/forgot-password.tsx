import { useRef, useState } from 'react';
import { Pressable, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { AppText, PrimaryButton, Screen, ThemedTextInput as TextInput } from '../src/components';
import { spacing, useAppTheme } from '../src/constants';
import { passwordRecovery } from '../src/features/auth/passwordRecoveryClient';
import { openSupportLink } from '../src/features/support/supportLinks';

export default function ForgotPasswordScreen() {
  const router = useRouter(); const theme = useAppTheme();
  const [email, setEmail] = useState(''); const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false); const [error, setError] = useState(''); const lock = useRef(false);
  const send = async () => {
    if (lock.current) return; lock.current = true; setBusy(true); setError(''); setSent(false);
    try { await passwordRecovery.request(email); setSent(true); }
    catch (cause) {
      const reason = cause instanceof Error ? cause.message : '';
      if (reason === 'recovery_request_limited') {
        setError('요청이 너무 잦아요. 직전에 발송 완료 안내를 받은 메일을 확인하거나 잠시 후 다시 요청해 주세요.');
      } else if (reason === 'recovery_delivery_unconfirmed') {
        setError('앱에서 이번 요청을 확인하지 못했어요. 마지막으로 발송 완료 안내를 받은 링크를 사용하거나 잠시 후 다시 요청해 주세요.');
      } else {
        setError('이메일 주소와 네트워크를 확인해 주세요. 잠시 후 다시 요청하거나 문의해 주세요.');
      }
    }
    finally { lock.current = false; setBusy(false); }
  };
  return <Screen><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: spacing.lg, paddingBottom: spacing.xxl }}>
    <Pressable accessibilityRole="button" onPress={() => router.back()}><AppText>‹ 돌아가기</AppText></Pressable>
    <AppText variant="title">비밀번호 찾기</AppText>
    <AppText>가입한 이메일을 입력해 주세요. 이메일 링크는 요청한 이 기기에서 열어 주세요.</AppText>
    <TextInput accessibilityLabel="이메일" value={email} onChangeText={setEmail} editable={!busy} keyboardType="email-address" autoCapitalize="none" autoComplete="email" style={{ padding: spacing.md, borderWidth: 1, borderColor: theme.border, borderRadius: 12, color: theme.text, backgroundColor: theme.surface }} />
    {sent ? <AppText accessibilityRole="alert">등록된 이메일이라면 재설정 안내가 전송됩니다. 스팸함도 확인해 주세요. 링크가 만료되면 다시 요청해 주세요.</AppText> : null}
    {error ? <AppText accessibilityRole="alert" style={{ color: theme.accent }}>{error}</AppText> : null}
    <PrimaryButton label={busy ? '요청 중...' : '재설정 이메일 요청'} disabled={busy || !email.trim()} onPress={() => void send()} />
    <Pressable accessibilityRole="link" onPress={() => void openSupportLink('privacy')}><AppText variant="caption" tone="secondary">개인정보처리방침</AppText></Pressable>
  </ScrollView></Screen>;
}
