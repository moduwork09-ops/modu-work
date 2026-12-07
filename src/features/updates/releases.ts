import type { ComponentProps } from 'react';
import type MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';

export type Release = {
  version: string;
  title: string;
  changes: ReadonlyArray<{ icon: ComponentProps<typeof MaterialCommunityIcons>['name']; title: string; description: string }>;
};

export const releases: readonly Release[] = [
  {
    version: '1.0.1',
    title: '모두의 근무가 더 편리해졌어요!',
    changes: [
      { icon: 'weather-night', title: '다크 모드 지원', description: '휴대폰의 화면 설정에 맞춰 자동으로 변경돼요.\n야간근무 중에도 편안하게 사용하세요.' },
      { icon: 'check-circle-outline', title: '사용성 및 안정성 개선', description: '더욱 쾌적한 모두의 근무를 만나보세요.' },
    ],
  },
];

export function compareVersions(left: string, right: string) {
  const a = left.split('.').map(Number);
  const b = right.split('.').map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

export const historyForVersion = (version: string) => releases
  .filter(release => compareVersions(release.version, version) <= 0)
  .sort((a, b) => compareVersions(b.version, a.version));
