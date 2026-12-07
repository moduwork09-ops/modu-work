import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { addEventListener, getLinkingURL } from 'expo-linking';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { Pressable, ScrollView } from 'react-native';
import { AppText, PrimaryButton, Screen, ThemedTextInput as TextInput } from '../src/components';
import { spacing, useAppTheme } from '../src/constants';
import { passwordRecovery } from '../src/features/auth/passwordRecoveryClient';

function subscribeToLinks(onChange: () => void) {
  const subscription = addEventListener('url', onChange);
  return () => subscription.remove();
}

export default function ResetPasswordScreen() {
  const url = useSyncExternalStore(subscribeToLinks, getLinkingURL, () => null);
  const { code } = useLocalSearchParams<{ code?: string | string[] }>();
  const router = useRouter(); const theme = useAppTheme();
  const [state, setState] = useState<'checking' | 'ready' | 'missing' | 'invalid' | 'done'>('checking');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const lock = useRef(false);
  useEffect(() => {
    let active = true;
    setState('checking');
    setPassword(''); setConfirmation(''); setEmail(''); setError('');
    if (!url) { setState('missing'); return; }
    if (typeof code !== 'string') { setState('invalid'); return; }
    void Promise.resolve().then(() => passwordRecovery.accept(url, code)).then(value => { if (active) { setEmail(value.email); setState('ready'); } })
      .catch(() => { if (active) setState('invalid'); });
    return () => { active = false; };
  }, [url, code]);
  const update = async () => {
    if (lock.current || state !== 'ready') return; lock.current = true; setBusy(true); setError('');
    try { await passwordRecovery.update(password, confirmation); setPassword(''); setConfirmation(''); setState('done'); }
    catch (e) { const message = e instanceof Error ? e.message : ''; if (message === 'invalid_recovery_link') setState('invalid'); else setError(message.includes('비밀번호') ? message : '변경을 완료하지 못했어요. 비밀번호 조건과 네트워크를 확인하고 다시 시도해 주세요.'); }
    finally { lock.current = false; setBusy(false); }
  };
  return <Screen><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: spacing.lg, paddingBottom: spacing.xxl }}>
    <AppText variant="title">새 비밀번호 설정</AppText>
    {state === 'checking' ? <AppText>링크를 확인하고 있어요.</AppText> : null}
    {state === 'missing' || state === 'invalid' ? <><AppText accessibilityRole="alert">{state === 'missing' ? '요청한 기기에서 최신 비밀번호 재설정 이메일 링크를 열어 주세요.' : '유효하지 않거나 만료된 링크입니다. 요청한 기기에서 최신 이메일 링크를 열거나 다시 요청해 주세요.'}</AppText><PrimaryButton label="이메일 다시 요청" onPress={() => { router.replace('/forgot-password' as Href); }} /></> : null}
    {state === 'ready' ? <><AppText>{email}의 비밀번호를 변경합니다.</AppText><AppText variant="caption" tone="secondary">8자 이상 입력해 주세요. 기존 로그인 계정은 전환되지 않습니다.</AppText>
      <TextInput accessibilityLabel="새 비밀번호" placeholder="새 비밀번호" placeholderTextColor={theme.textSecondary} value={password} onChangeText={setPassword} secureTextEntry editable={!busy} autoCapitalize="none" autoComplete="new-password" style={{ padding: spacing.md, borderWidth: 1, borderColor: theme.border, borderRadius: 12, color: theme.text }} />
      <TextInput accessibilityLabel="새 비밀번호 확인" placeholder="새 비밀번호 확인" placeholderTextColor={theme.textSecondary} value={confirmation} onChangeText={setConfirmation} secureTextEntry editable={!busy} autoCapitalize="none" autoComplete="new-password" style={{ padding: spacing.md, borderWidth: 1, borderColor: theme.border, borderRadius: 12, color: theme.text }} />
      {error ? <AppText accessibilityRole="alert" style={{ color: theme.accent }}>{error}</AppText> : null}
      <PrimaryButton label={busy ? '변경 중...' : '비밀번호 변경'} disabled={busy} onPress={() => void update()} /></> : null}
    {state === 'done' ? <AppText accessibilityRole="alert">비밀번호가 변경되었습니다. 새 비밀번호로 로그인해 주세요.</AppText> : null}
    <Pressable accessibilityRole="button" disabled={busy} onPress={() => { void passwordRecovery.cancel().catch(() => {}); router.replace('/'); }}><AppText>돌아가기</AppText></Pressable>
  </ScrollView></Screen>;
}
