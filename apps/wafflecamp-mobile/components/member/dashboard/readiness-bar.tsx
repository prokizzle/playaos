import { StyleSheet, Text, View } from 'react-native';
import { ProgressBar, useTheme } from 'react-native-paper';

export function ReadinessBar({ percentage }: { percentage: number }) {
  const theme = useTheme();
  return (
    <View style={styles.mtXs}>
      <ProgressBar
        progress={percentage / 100}
        color={percentage === 100 ? 'rgb(34, 197, 94)' : 'rgb(242, 166, 38)'}
        style={styles.progressBar}
      />
      <Text style={[styles.labelSm, { color: theme.colors.outline }, styles.mtXs]}>
        {percentage}% ready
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
  mtXs: {
    marginTop: 6,
  },
});
