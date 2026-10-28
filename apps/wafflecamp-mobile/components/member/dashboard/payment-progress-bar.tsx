import { StyleSheet, Text, View } from 'react-native';
import { ProgressBar, useTheme } from 'react-native-paper';

export function PaymentProgressBar({ paid, owed }: { paid: number; owed: number }) {
  const theme = useTheme();
  const pct = owed > 0 ? Math.min(1, paid / owed) : 0;
  const remaining = owed - paid;
  const isPaidInFull = remaining <= 0;

  return (
    <View style={styles.mtSm}>
      <ProgressBar
        progress={pct}
        color={isPaidInFull ? 'rgb(34, 197, 94)' : 'rgb(242, 166, 38)'}
        style={styles.progressBar}
      />
      <Text style={[styles.labelSm, { color: theme.colors.outline }, styles.mtXs]}>
        {isPaidInFull
          ? 'Paid in full'
          : `$${remaining.toFixed(2)} remaining of $${owed.toFixed(2)}`}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  progressBar: {
    height: 10,
    borderRadius: 9999,
  },
  labelSm: {
    fontSize: 11,
    lineHeight: 13,
    fontWeight: '500',
  },
  mtSm: {
    marginTop: 8,
  },
  mtXs: {
    marginTop: 6,
  },
});
