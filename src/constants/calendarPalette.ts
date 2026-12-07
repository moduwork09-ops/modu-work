import type { AppTheme } from './theme';
import { CALENDAR_SELECTION_BACKGROUND } from '../features/calendar/calendarCellVisualState';
import { getColorContrast, getContrastingTextColor } from '../features/colors/readableColor';

const lightCalendar = {
  weekday: '#5F6873', selected: CALENDAR_SELECTION_BACKGROUND, teamBadge: '#DCEBFA',
  personal: '#466B8D', personalTint: '#EAF2FA', shared: '#4C7A65', sharedTint: '#EDF4ED',
  memo: '#82689A', memoTint: '#F2EDF7', gap: '#AD644F', gapTint: '#FCEEE8',
  summaryLabel: '#596571', gapRow: '#EEF5F1', memoRow: '#F6F1F8',
  homeGap: '#FFF1EC', editorGap: '#FDE7E1', sticker: '#F7F4F0', selectedSticker: '#FFF0EA',
};

const darkCalendar: Record<keyof typeof lightCalendar, string> = {
  weekday: '#D4DBE2', selected: '#31495E', teamBadge: '#38546B',
  personal: '#B6DCFF', personalTint: '#2A4155', shared: '#B7DEC6', sharedTint: '#2B403B',
  memo: '#DDC7F0', memoTint: '#3D354A', gap: '#FFC4AE', gapTint: '#4A3935',
  summaryLabel: '#D2D9E0', gapRow: '#2B403B', memoRow: '#3D354A',
  homeGap: '#4A3935', editorGap: '#4A3935', sticker: '#2B4051', selectedSticker: '#4A3935',
};

export function getCalendarPalette(theme: Pick<AppTheme, 'isDark'>) {
  return theme.isDark ? darkCalendar : lightCalendar;
}

export function getShiftLabelColor(theme: Pick<AppTheme, 'isDark'>, shift: { color: string; textColor: string }) {
  return theme.isDark ? getContrastingTextColor(shift.color, shift.textColor) : shift.textColor;
}

export function getShiftBadgeOutlineColor(theme: AppTheme, fill: string) {
  if (!theme.isDark) return undefined;
  const surfaces = [theme.background, theme.surface, theme.surfaceRaised, darkCalendar.selected];
  return surfaces.some(surface => getColorContrast(fill, surface) < 3) ? theme.textSecondary : undefined;
}
