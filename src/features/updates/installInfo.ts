import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { checkUpdateNotice, type Installation } from './updateNotice';
import { releases } from './releases';

export const installedVersion = (Constants.executionEnvironment !== 'storeClient' && Application.nativeApplicationVersion)
  || Constants.expoConfig?.version || '';

async function getInstallation(): Promise<Installation> {
  if (Platform.OS === 'android' && Constants.executionEnvironment !== 'storeClient') {
    const [first, last] = await Promise.all([Application.getInstallationTimeAsync(), Application.getLastUpdateTimeAsync()]);
    const installedAt = first.getTime();
    if (!Number.isFinite(installedAt) || !Number.isFinite(last.getTime())) throw new Error('Unknown install time');
    return { installedAt, wasUpdated: last.getTime() > installedAt };
  }
  // Other hosts lack Android's package update timestamp. Recognize existing local setup only.
  const keys = await AsyncStorage.getAllKeys();
  const wasUpdated = keys.some(key => /^modu-work\.(?:user\.[^.]+\.)?(?:shift-settings|tutorial-completion)\.v1$/.test(key));
  const installedAt = Platform.OS === 'ios' ? (await Application.getInstallationTimeAsync()).getTime() : null;
  return { installedAt, wasUpdated };
}

export async function loadUpdateNotice() {
  return checkUpdateNotice(AsyncStorage, installedVersion, releases, await getInstallation());
}
