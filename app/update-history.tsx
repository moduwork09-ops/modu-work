import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppText, Card, Screen } from '../src/components';
import { spacing, useAppTheme } from '../src/constants';
import { installedVersion } from '../src/features/updates/installInfo';
import { historyForVersion, type Release } from '../src/features/updates/releases';
import { ReleaseSheet } from '../src/features/updates/ReleaseSheet';

export default function UpdateHistoryScreen() {
  const router = useRouter();
  const theme = useAppTheme();
  const [selected, setSelected] = useState<Release | null>(null);
  const history = historyForVersion(installedVersion);
  return <Screen>
    <View style={styles.header}>
      <Pressable accessibilityRole="button" accessibilityLabel="뒤로" onPress={() => router.back()} style={styles.back}>
        <MaterialCommunityIcons name="arrow-left" size={24} color={theme.primary} />
      </Pressable>
      <AppText variant="heading" accessibilityRole="header">업데이트 내역</AppText>
    </View>
    <ScrollView contentContainerStyle={styles.list}>
      {history.map(release => <Pressable key={release.version} accessibilityRole="button" accessibilityLabel={`v${release.version} ${release.title}`} onPress={() => setSelected(release)}>
        <Card><View style={styles.row}><View style={styles.copy}>
          <AppText variant="caption" tone="secondary">v{release.version}</AppText>
          <AppText>{release.title}</AppText>
        </View><MaterialCommunityIcons name="chevron-right" size={22} color={theme.textSecondary} /></View></Card>
      </Pressable>)}
      {!history.length && <AppText tone="secondary">등록된 업데이트 내역이 없어요.</AppText>}
    </ScrollView>
    {selected && <ReleaseSheet release={selected} close={() => setSelected(null)} />}
  </Screen>;
}
const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm }, back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  list: { gap: spacing.sm, paddingVertical: spacing.md }, row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  copy: { flex: 1, gap: spacing.xs },
});
