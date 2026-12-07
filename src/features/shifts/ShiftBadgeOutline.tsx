import { StyleSheet, View } from 'react-native';

import { radius, type AppTheme } from '../../constants/theme';
import { getShiftBadgeOutlineColor } from '../../constants/calendarPalette';

export function ShiftBadgeOutline({ theme, color, cornerRadius = radius.sm }: {
  theme: AppTheme; color: string; cornerRadius?: number;
}) {
  const borderColor = getShiftBadgeOutlineColor(theme, color);
  if (!borderColor) return null;
  return <View pointerEvents="none" accessible={false} importantForAccessibility="no"
    style={[StyleSheet.absoluteFill, { borderRadius: cornerRadius, borderColor, borderWidth: 1 }]} />;
}
