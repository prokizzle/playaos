import { StyleSheet, Text, View } from 'react-native';
import { ProgressBar, useTheme } from 'react-native-paper';

export function ProgressSummary({ total, packed }: { total: number; packed: number }) {
  const theme = useTheme();
  const pct = total > 0 ? Math.round((packed / total) * 100) : 0;
  return (
    <View style={styles.progressWrap}>
      <View style={styles.progressLabelRow}>
        <Text style={[styles.bodyMd, { color: theme.colors.onSurfaceVariant, fontWeight: '600' }]}>
          {packed} of {total} packed
        </Text>
        <Text style={[styles.bodySm, { color: theme.colors.onSurfaceVariant }]}>{pct}%</Text>
      </View>
      <ProgressBar progress={pct / 100} />
    </View>
  );
}

const styles = StyleSheet.create({
  bodyMd: {
    fontSize: 15,
    lineHeight: 20,
  },
  bodySm: {
    fontSize: 13,
    lineHeight: 18,
  },
  progressLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  progressWrap: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 8,
  },
});
