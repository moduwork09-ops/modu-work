import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText, PrimaryButton } from '../../components';
import { radius, spacing, useAppTheme } from '../../constants';
import type { Release } from './releases';

type Props = { release: Release; close(): void; saving?: boolean; error?: boolean };

export function ReleaseSheet({ release, close, saving, error }: Props) {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal transparent animationType="slide" visible onRequestClose={close}>
      <View style={[styles.overlay, { backgroundColor: theme.scrim }]}>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={close} />
        <View accessibilityViewIsModal style={[styles.sheet, { backgroundColor: theme.surface, paddingBottom: Math.max(spacing.lg, insets.bottom) }]}>
          <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
            <View style={styles.header}>
              <AppText variant="caption" style={{ color: theme.primary }}>업데이트 · v{release.version}</AppText>
              <Pressable accessibilityLabel="닫기" accessibilityRole="button" disabled={saving} onPress={close} style={styles.close}>
                <MaterialCommunityIcons name="close" size={22} color={theme.textSecondary} />
              </Pressable>
            </View>
            <AppText accessibilityRole="header" variant="heading">{release.title}</AppText>
            {release.changes.map(change => <View key={change.title} style={styles.change}>
              <View style={[styles.icon, { backgroundColor: theme.surfaceMuted }]}>
                <MaterialCommunityIcons name={change.icon} size={23} color={theme.primary} />
              </View>
              <View style={styles.copy}>
                <AppText style={styles.bold}>{change.title}</AppText>
                <AppText tone="secondary">{change.description}</AppText>
              </View>
            </View>)}
          </ScrollView>
          {error && <AppText accessibilityRole="alert">확인 기록을 저장하지 못했어요. 다시 눌러 주세요.</AppText>}
          <PrimaryButton label="확인" disabled={saving} onPress={close} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end' },
  sheet: { maxHeight: '88%', borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: spacing.md },
  scroll: { flexShrink: 1 }, content: { gap: spacing.md, paddingBottom: spacing.xs },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  change: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  icon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md },
  copy: { flex: 1, gap: spacing.xs }, bold: { fontWeight: '700' },
});
