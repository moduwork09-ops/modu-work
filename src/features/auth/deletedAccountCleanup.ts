import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase, SUPABASE_AUTH_STORAGE_KEY } from '../../lib/supabase';
import { setNotificationOwner } from '../notifications/notificationRuntime';
import { syncMonthlyWidgetSnapshot } from '../widget/widgetBridge';
import { PASSWORD_RECOVERY_STORAGE_KEY } from './passwordRecovery';
import { createEmptyMonthlyWidgetSnapshot } from '../widget/monthlyWidgetSnapshot';

const markerPrefix = 'modu-work.deletion-cleanup.';
const confirmedDeletedOwners = new Set<string>();
export const isKnownDeletedAccount = (owner?: string) => Boolean(owner && confirmedDeletedOwners.has(owner));
export async function hasPendingDeletedAccount(owner: string) {
  const confirmed = isKnownDeletedAccount(owner) || await AsyncStorage.getItem(markerPrefix + owner) === 'confirmed';
  if (confirmed) confirmedDeletedOwners.add(owner);
  return confirmed;
}
export const deletedOwnerPrefix = (owner: string) => `modu-work.user.${owner}.`;

export async function cleanupDeletedAccount(owner: string) {
  confirmedDeletedOwners.add(owner);
  // Set only after the server has confirmed its atomic transaction. Survives IO failures.
  let failed = false;
  const attempt = async (action: () => Promise<unknown>) => { try { await action(); } catch { failed = true; } };
  await attempt(() => AsyncStorage.setItem(markerPrefix + owner, 'confirmed'));
  await attempt(async () => {
    const keys = await AsyncStorage.getAllKeys();
    await AsyncStorage.multiRemove(keys.filter(key => key.startsWith(deletedOwnerPrefix(owner))));
  });
  await attempt(async () => {
    const raw = await AsyncStorage.getItem(PASSWORD_RECOVERY_STORAGE_KEY);
    if (raw) {
      const recovery = JSON.parse(raw) as { user?: { id?: string } };
      if (!recovery.user?.id) throw new Error('Unknown recovery session owner');
      if (recovery.user.id === owner) {
        await AsyncStorage.multiRemove([PASSWORD_RECOVERY_STORAGE_KEY, `${PASSWORD_RECOVERY_STORAGE_KEY}-user`]);
      }
    }
    // A verifier for an uncompleted email request has no known account owner;
    // do not erase a different person's in-progress recovery request.
  });
  const { data, error } = await supabase.auth.getSession();
  if (error) failed = true;
  // Never clear another account's widget, notifications or shared auth storage.
  if (!error && (!data.session || data.session.user.id === owner)) {
    await attempt(() => setNotificationOwner(null));
    await attempt(() => syncMonthlyWidgetSnapshot(createEmptyMonthlyWidgetSnapshot()));
    if (data.session?.user.id === owner) {
      await attempt(async () => {
        const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' });
        if (signOutError) throw signOutError;
      });
      // Remove this client's persisted session even when the deleted server session
      // makes signOut fail. Other accounts cannot sign in during this auth operation.
      const current = await supabase.auth.getSession();
      if (!current.data.session || current.data.session.user.id === owner) {
        await attempt(() => AsyncStorage.multiRemove([SUPABASE_AUTH_STORAGE_KEY, `${SUPABASE_AUTH_STORAGE_KEY}-user`, `${SUPABASE_AUTH_STORAGE_KEY}-code-verifier`]));
      }
    }
  }
  if (failed) throw new Error('Deleted account local cleanup pending');
  await AsyncStorage.removeItem(markerPrefix + owner);
}

export async function resumeDeletedAccountCleanup() {
  const keys = await AsyncStorage.getAllKeys();
  for (const key of keys.filter(key => key.startsWith(markerPrefix))) {
    const owner = key.slice(markerPrefix.length);
    if (/^[0-9a-f-]{36}$/i.test(owner)) await cleanupDeletedAccount(owner);
  }
}
