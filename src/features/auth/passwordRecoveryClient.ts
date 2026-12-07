import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, processLock } from '@supabase/supabase-js';
import { CryptoDigestAlgorithm, CryptoEncoding, digestStringAsync, getRandomValues } from 'expo-crypto';
import { createPasswordRecovery, PASSWORD_RECOVERY_STORAGE_KEY } from './passwordRecovery';

// A dedicated PKCE verifier/session prevents a recovery link from replacing the
// main signed-in account. The normal login/signup client's flow is unchanged.
const storageKey = PASSWORD_RECOVERY_STORAGE_KEY;
const pendingKey = `${storageKey}-pending-s256`;
const sdkVerifierKey = `${storageKey}-code-verifier`;
// Local retention ceiling. The Auth server independently enforces email and code expiration.
const maxPendingAgeMs = 24 * 60 * 60 * 1000;
const serviceUrl = process.env.EXPO_PUBLIC_SUPABASE_URL!;
const publishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const client = createClient(serviceUrl, publishableKey, {
  auth: { storage: AsyncStorage, storageKey, flowType: 'pkce', persistSession: true,
    autoRefreshToken: false, detectSessionInUrl: false, lock: processLock },
});

async function readPendingVerifier() {
  const stored = await AsyncStorage.getItem(pendingKey);
  if (stored) {
    try {
      const pending = JSON.parse(stored);
      const age = Date.now() - pending?.createdAt;
      if (typeof pending?.verifier === 'string' && /^[0-9a-f]{64}$/.test(pending.verifier)
        && Number.isFinite(pending.createdAt) && age >= 0 && age < maxPendingAgeMs) return String(pending.verifier);
    } catch {
      // Discard an unreadable local request along with the temporary SDK slot.
    }
  }
  await AsyncStorage.multiRemove([pendingKey, sdkVerifierKey]);
  throw new Error('invalid_recovery_link');
}

export const passwordRecovery = createPasswordRecovery({
  async send(email, redirectTo) {
    const random = getRandomValues(new Uint8Array(32));
    const verifier = Array.from(random, byte => byte.toString(16).padStart(2, '0')).join('');
    const digest = await digestStringAsync(CryptoDigestAlgorithm.SHA256, verifier, { encoding: CryptoEncoding.BASE64 });
    const challenge = digest.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    if (!/^[A-Za-z0-9_-]{43}$/.test(challenge)) throw new Error('pkce_unavailable');

    const endpoint = new URL('auth/v1/recover', serviceUrl.replace(/\/?$/, '/'));
    endpoint.searchParams.set('redirect_to', redirectTo);
    const response = await fetch(endpoint.toString(), {
      method: 'POST',
      headers: { apikey: publishableKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, code_challenge: challenge, code_challenge_method: 's256' }),
    }).catch(() => { throw new Error('recovery_delivery_unconfirmed'); });
    if (response.status === 429) throw new Error('recovery_request_limited');
    if (response.status >= 500) throw new Error('recovery_delivery_unconfirmed');
    if (!response.ok) throw new Error('recovery_request_failed');
    // A rejected or unacknowledged resend must not replace the last confirmed request.
    await AsyncStorage.setItem(pendingKey, JSON.stringify({ verifier, createdAt: Date.now() }))
      .catch(() => { throw new Error('recovery_delivery_unconfirmed'); });
  },
  async exchange(code) {
    const verifier = await readPendingVerifier();
    // Auth JS derives its recovery marker from this JSON-encoded slot. It consumes
    // the slot on failed exchanges too, so the current request keeps its own proof.
    await AsyncStorage.setItem(sdkVerifierKey, JSON.stringify(`${verifier}/recovery`));
    const { data, error } = await client.auth.exchangeCodeForSession(code);
    if (error || !data.session) throw new Error('invalid_recovery_link');
    await AsyncStorage.removeItem(pendingKey);
    return { userId: data.session.user.id, email: data.session.user.email ?? '',
      expiresAt: data.session.expires_at ?? 0, recovery: 'redirectType' in data && data.redirectType === 'recovery' };
  },
  async verifyOwner() {
    const { data, error } = await client.auth.getUser();
    return error ? null : data.user?.id ?? null;
  },
  async update(password) {
    const { error } = await client.auth.updateUser({ password });
    if (error) throw error;
  },
  async clear({ keepPendingRequest = false } = {}) {
    try {
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error && error.status !== 401 && error.status !== 403 && error.status !== 404) throw error;
    } finally {
      const keys = [storageKey, `${storageKey}-user`, sdkVerifierKey];
      if (!keepPendingRequest) keys.push(pendingKey);
      await AsyncStorage.multiRemove(keys);
    }
  },
});
