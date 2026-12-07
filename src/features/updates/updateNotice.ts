import { compareVersions, type Release } from './releases';

const key = '@modu-work/update-notice-v1';
type Storage = { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void> };
export type Installation = { installedAt: number | null; wasUpdated: boolean };
const isVersion = (value: unknown): value is string => typeof value === 'string' && /^\d+\.\d+\.\d+$/.test(value);

export async function checkUpdateNotice(storage: Storage, version: string, catalog: readonly Release[], install: Installation) {
  if (!isVersion(version)) return null;
  const raw = await storage.getItem(key);
  let last: string | null = null;
  if (raw) {
    try {
      const marker = JSON.parse(raw);
      if (marker?.installedAt === install.installedAt && isVersion(marker.version)) last = marker.version;
    } catch { /* Recover a damaged marker using installation evidence. */ }
  }
  if (last && compareVersions(last, version) >= 0) return null;
  const acknowledge = () => storage.setItem(key, JSON.stringify({ installedAt: install.installedAt, version }));
  const release = catalog.find(item => item.version === version);
  if (release && (last || install.wasUpdated)) return { release, acknowledge };
  await acknowledge();
  return null;
}

export function canPresentUpdate(segments: readonly string[], promptSettled: boolean, ready: boolean) {
  if (!ready || !promptSettled) return false;
  return (segments.length === 1 && segments[0] === 'auth') ||
    (segments[0] === '(tabs)' && (segments.length === 1 || (segments.length === 2 && segments[1] === 'index')));
}
