import { useSyncExternalStore } from 'react';
import { Appearance } from 'react-native';

export const brandColors = {
  deepNavy: '#243447',
  warmIvory: '#F8F6F1',
  coral: '#F28C72',
  sage: '#A8B8A0',
  charcoal: '#252525',
  white: '#FFFFFF',
} as const;

export const spacing = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
} as const;

export const typography = {
  title: { fontSize: 28, lineHeight: 36, fontWeight: '700' },
  heading: { fontSize: 22, lineHeight: 30, fontWeight: '700' },
  body: { fontSize: 16, lineHeight: 24, fontWeight: '400' },
  caption: { fontSize: 14, lineHeight: 20, fontWeight: '400' },
  button: { fontSize: 16, lineHeight: 24, fontWeight: '700' },
} as const;

export const calendarShiftColors = {
  day: { background: '#FFF640', text: '#5C4100' },
  night: { background: brandColors.deepNavy, text: brandColors.white },
  offDuty: { background: '#ECEAF4', text: '#5E5A75' },
  rest: { background: '#E3EBE0', text: '#4C6350' },
  annualLeave: { background: '#FCE0D8', text: '#A84D37' },
  training: { background: '#DCEAF5', text: '#365C7D' },
} as const;

export type ThemeMode = 'light' | 'dark' | 'system';

export type AppTheme = {
  isDark: boolean;
  surfaceRaised: string;
  surfaceMuted: string;
  onPrimary: string;
  disabledText: string;
  scrim: string;
  saturday: string;
  sunday: string;
  background: string;
  surface: string;
  text: string;
  textSecondary: string;
  primary: string;
  accent: string;
  rest: string;
  border: string;
};

export const lightTheme: AppTheme = {
  isDark: false,
  surfaceRaised: brandColors.white,
  surfaceMuted: brandColors.warmIvory,
  onPrimary: brandColors.white,
  disabledText: '#66727D',
  scrim: 'rgba(0,0,0,0.4)',
  saturday: '#1976D2',
  sunday: '#E53935',
  background: brandColors.warmIvory,
  surface: '#FFFFFF',
  text: brandColors.charcoal,
  textSecondary: '#66727D',
  primary: brandColors.deepNavy,
  accent: brandColors.coral,
  rest: brandColors.sage,
  border: '#E5E1D9',
};

export const darkTheme: AppTheme = {
  isDark: true,
  surfaceRaised: '#2B4051',
  surfaceMuted: '#1E2D3B',
  onPrimary: '#172A3B',
  disabledText: '#ACB9C3',
  scrim: 'rgba(8,15,21,0.72)',
  saturday: '#91C5FF',
  sunday: '#FFA79D',
  background: '#18232E',
  surface: '#243447',
  text: '#F8F6F1',
  textSecondary: '#C5CDD2',
  primary: '#A8D2FF',
  accent: brandColors.coral,
  rest: brandColors.sage,
  border: '#566A7A',
};

// Build each style sheet once. System appearance changes select the matching sheet.
export function createThemedStyles<T>(factory: (theme: AppTheme) => T): () => T {
  const light = factory(lightTheme);
  const dark = factory(darkTheme);
  return function useThemedStyles() {
    return useAppTheme().isDark ? dark : light;
  };
}

function subscribeToAppearance(notify: () => void) {
  const subscription = Appearance.addChangeListener(notify);
  return () => subscription.remove();
}

const serverScheme = () => 'light' as const;

export function useAppTheme(): AppTheme {
  const scheme = useSyncExternalStore(subscribeToAppearance, Appearance.getColorScheme, serverScheme);
  return scheme === 'dark' ? darkTheme : lightTheme;
}
