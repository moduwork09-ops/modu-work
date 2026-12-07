import { useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { AppText, PrimaryButton, Screen, ThemedTextInput as TextInput } from '../src/components';
import { spacing, useAppTheme } from '../src/constants';
import { useAuth } from '../src/features/auth/AuthContext';
import { accountDeletionErrorMessage } from '../src/features/auth/accountDeletion';
import { openSupportLink } from '../src/features/support/supportLinks';

export default function DeleteAccountScreen() {
  const router = useRouter(); const theme = useAppTheme();
  const { session, deleteAccount } = useAuth();
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false); const lock = useRef(false);
  const [error, setError] = useState('');
  const owner = session?.user.id;
  const remove = async () => {
    if (!owner || confirmation !== '탈퇴' || lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try {
      const result = await deleteAccount(owner);
      Alert.alert('계정이 삭제되었습니다.', result.cleanupPending ? '서버 삭제는 완료됐지만 기기 내 정리가 일부 남았어요. 앱을 다시 열어 확인하거나 문의해 주세요. 내보낸 백업은 별도로 삭제해 주세요.' : '이 기기에서 로그아웃했습니다. 내보낸 백업과 공유한 사본은 별도로 삭제해 주세요.');
    } catch (e) { setError(accountDeletionErrorMessage(e)); }
    finally { lock.current = false; setBusy(false); }
  };
  const confirm = () => {
    if (!owner || confirmation !== '탈퇴' || lock.current) return;
    Alert.alert('계정을 영구 삭제할까요?', '삭제한 계정과 개인 데이터는 복구할 수 없습니다.', [
      { text: '취소', style: 'cancel' }, { text: '계정 영구 삭제', style: 'destructive', onPress: () => void remove() },
    ]);
  };
  return <Screen><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: spacing.lg, paddingBottom: spacing.xxl }}>
    <Pressable accessibilityRole="button" disabled={busy} onPress={() => router.back()}><AppText>‹ 내 정보</AppText></Pressable>
    <AppText variant="title">회원 탈퇴</AppText>
    <AppText>{session?.user.email}</AppText>
    <AppText>인증 계정, 프로필과 계정에 연결된 개인 설정·가용시간·프리셋 원본·피드백·푸시 토큰·이용권 정보가 삭제됩니다. 삭제한 정보는 복구할 수 없습니다.</AppText>
    <AppText>일반 멤버는 그룹에서 자동 탈퇴합니다. 소유자는 가입 시각이 가장 이른 활성 멤버에게 소유권을 넘기고, 가입 시각이 같으면 내부 식별자 순으로 선정합니다. 승계할 멤버와 타인의 자료가 모두 없으면 그룹을 삭제합니다. 승계할 멤버 없이 타인의 일정이나 이력이 남으면 같은 그룹에 보존하고 신규 가입을 막습니다.</AppText>
    <AppText>다른 구성원이 사용하는 공동 일정과 다른 사람이 적용한 근무표 사본은 유지합니다. 본인의 공개 프리셋은 공개 철회 후 원본을 삭제합니다. 남은 공동 일정에서 탈퇴자의 작성자 참조를 제거하며 그룹 소유자만 해당 일정을 관리합니다. 탈퇴자가 발행한 초대는 폐기합니다. 다른 사람의 프리셋 수령·검증 이력은 원본과의 연결을 끊어 보존하고, 사용한 일회용 코드는 다시 사용할 수 없습니다.</AppText>
    <AppText>삭제 성공 후 이 계정의 기기 내 데이터와 세션을 정리합니다. 내보낸 백업, 다른 기기와 공유한 사본은 직접 삭제해야 할 수 있습니다.</AppText>
    <AppText variant="caption" tone="secondary">계속하려면 아래에 ‘탈퇴’를 입력해 주세요.</AppText>
    <TextInput accessibilityLabel="탈퇴 확인 문구" value={confirmation} onChangeText={setConfirmation} editable={!busy} autoCorrect={false} style={{ borderWidth: 1, borderColor: theme.border, borderRadius: 12, padding: spacing.md, color: theme.text, backgroundColor: theme.surface }} />
    {error ? <AppText accessibilityRole="alert" style={{ color: theme.accent }}>{error}</AppText> : null}
    <PrimaryButton label={busy ? '삭제 확인 중...' : '회원 탈퇴'} disabled={busy || confirmation !== '탈퇴' || !owner} onPress={confirm} />
    <View><Pressable accessibilityRole="link" onPress={() => void openSupportLink('contact')}><AppText variant="caption" tone="secondary">도움이 필요하면 moduwork09@gmail.com</AppText></Pressable></View>
  </ScrollView></Screen>;
}
