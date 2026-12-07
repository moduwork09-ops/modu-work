import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAccountDeletionController, type AccountDeletionResult } from './accountDeletion';
import { cleanupDeletedAccount, resumeDeletedAccountCleanup, hasPendingDeletedAccount, isKnownDeletedAccount } from './deletedAccountCleanup';
import type { Session } from '@supabase/supabase-js';
import { createContext, use, useEffect, useMemo, useRef, useState } from 'react';

import { supabase, SUPABASE_AUTH_STORAGE_KEY } from '../../lib/supabase';
import { setNotificationOwner } from '../notifications/notificationRuntime';
import { refreshTogetherPushRegistration, unregisterTogetherPushBeforeSignOut } from '../notifications/togetherPushClient';

type AuthResult = { error: Error | null };

type AuthContextValue = {
  isLoading: boolean;
  deleteAccount: (expectedOwner: string) => Promise<AccountDeletionResult>;
  session: Session | null;
  signIn: (email: string, password: string) => Promise<AuthResult>;
  signOut: () => Promise<AuthResult>;
  signUp: (email: string, password: string) => Promise<AuthResult>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: React.PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const deleting = useRef(false);
  const ownerRef = useRef<string | null>(null);
  const deletion = useMemo(() => createAccountDeletionController({
    async currentOwner() { const { data, error } = await supabase.auth.getSession(); return error ? null : data.session?.user.id ?? null; },
    async request(owner) {
      const { data, error } = await supabase.rpc('delete_my_account', { p_expected_user_id: owner });
      if (error) throw error;
      return data;
    },
    cleanup: cleanupDeletedAccount,
  }), []);

  useEffect(() => {
    let isMounted = true;
    let authEventReceived = false;
    let cleanupReady = false;

    void resumeDeletedAccountCleanup().catch(() => {
      console.warn('Deleted account local cleanup will retry on next launch.');
    }).then(() => supabase.auth.getSession()).then(async ({ data, error }) => {
      if (error) throw error;
      const activeSession = data.session && !(await hasPendingDeletedAccount(data.session.user.id)) ? data.session : null;
      cleanupReady = true;
      if (!isMounted || authEventReceived) return;
      void setNotificationOwner(activeSession?.user.id ?? null).catch(() => console.warn('Unable to clear previous local notifications.'));
      ownerRef.current = activeSession?.user.id ?? null;
      setSession(activeSession);
      setIsLoading(false);
    }).catch(() => { cleanupReady = true; if (isMounted) { ownerRef.current = null; setSession(null); setIsLoading(false); } });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!isMounted || !cleanupReady) return;
      authEventReceived = true;
      const activeSession = nextSession && !isKnownDeletedAccount(nextSession.user.id) ? nextSession : null;
      void setNotificationOwner(activeSession?.user.id ?? null).catch(() => console.warn('Unable to clear previous local notifications.'));
      ownerRef.current = activeSession?.user.id ?? null;
      setSession(activeSession);
      setIsLoading(false);
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      isLoading,
      session,
      deleteAccount: async (expectedOwner) => {
        if (deleting.current || ownerRef.current !== expectedOwner) throw new Error('account_changed');
        deleting.current = true;
        try {
          const result = await deletion.run(expectedOwner);
          if (ownerRef.current === expectedOwner) {
            try { await AsyncStorage.multiRemove([SUPABASE_AUTH_STORAGE_KEY, `${SUPABASE_AUTH_STORAGE_KEY}-user`, `${SUPABASE_AUTH_STORAGE_KEY}-code-verifier`]); }
            catch { result.cleanupPending = true; }
            ownerRef.current = null;
            setSession(null);
          }
          return result;
        } finally { deleting.current = false; }
      },
      signIn: async (email, password) => {
        if (deleting.current) return { error: new Error('계정 삭제 처리 중입니다.') };
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        return { error };
      },
      signOut: async () => {
        if (deleting.current) return { error: new Error('계정 삭제 처리 중입니다.') };
        const owner = session?.user.id;
        try {
          if (owner) await unregisterTogetherPushBeforeSignOut(owner);
        } catch {
          // A stale server token could deliver account A's event to account B on this device.
          return { error: new Error('푸시 알림 연결을 해제하지 못했어요. 네트워크를 확인하고 다시 시도해 주세요.') };
        }
        await setNotificationOwner(null);
        const { error } = await supabase.auth.signOut();
        if (error) {
          await setNotificationOwner(owner ?? null);
          if (owner) void refreshTogetherPushRegistration(owner).catch(() => {});
        }
        return { error };
      },
      signUp: async (email, password) => {
        if (deleting.current) return { error: new Error('계정 삭제 처리 중입니다.') };
        const { error } = await supabase.auth.signUp({ email: email.trim(), password });
        return { error };
      },
    }),
    [deletion, isLoading, session],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = use(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}
