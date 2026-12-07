import { Alert, Linking } from 'react-native';

export const PRIVACY_POLICY_URL = 'https://moduwork09-ops.github.io/modu-work/privacy.html';
export const SUPPORT_EMAIL = 'moduwork09@gmail.com';
export const ACCOUNT_DELETION_URL = 'https://moduwork09-ops.github.io/modu-work/delete-account.html';

export async function openSupportLink(kind: 'privacy' | 'contact' | 'deletion') {
  const url = kind === 'privacy' ? PRIVACY_POLICY_URL : kind === 'deletion' ? ACCOUNT_DELETION_URL : `mailto:${SUPPORT_EMAIL}`;
  try { await Linking.openURL(url); }
  catch { Alert.alert('연결할 수 없어요.', kind === 'contact' ? `메일 앱을 확인하거나 ${SUPPORT_EMAIL}으로 직접 문의해 주세요.` : `브라우저에서 열어 주세요.\n${url}`); }
}
