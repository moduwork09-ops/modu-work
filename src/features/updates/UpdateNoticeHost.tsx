import { useSegments } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useNotificationSettings } from '../notifications/NotificationProvider';
import { loadUpdateNotice } from './installInfo';
import { ReleaseSheet } from './ReleaseSheet';
import { canPresentUpdate } from './updateNotice';

export function UpdateNoticeHost({ ready }: { ready: boolean }) {
  const segments = useSegments();
  const { initialPromptSettled } = useNotificationSettings();
  const [pending, setPending] = useState<Awaited<ReturnType<typeof loadUpdateNotice>>>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const busy = useRef(false);
  useEffect(() => {
    let active = true;
    void loadUpdateNotice().then(result => { if (active) setPending(result); }).catch(() => {
      // Leave the marker untouched and retry on next launch if storage or package metadata was unavailable.
    });
    return () => { active = false; };
  }, []);
  if (!pending || !canPresentUpdate(segments, initialPromptSettled, ready)) return null;

  const close = async () => {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    try {
      await pending.acknowledge();
      setPending(null);
    } catch {
      setError(true);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };
  return <ReleaseSheet release={pending.release} close={() => void close()} saving={saving} error={error} />;
}
