import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from 'react-native-paper';
import type { GateRequirement } from '@/types/gates';

export function RequirementCard({
  requirement,
  onComplete,
}: {
  requirement: GateRequirement;
  onComplete: () => void;
}) {
  const { colors } = useTheme();
  const isComplete = requirement.status === 'complete';

  return (
    <View style={styles.reqRow}>
      <View
        style={[
          styles.reqDot,
          isComplete ? styles.reqDotComplete : { backgroundColor: colors.surfaceVariant },
        ]}
      >
        {isComplete && <Text style={styles.reqCheck}>✓</Text>}
      </View>
      <Text
        style={[
          styles.reqLabel,
          isComplete
            ? [styles.reqLabelComplete, { color: colors.onSurfaceVariant }]
            : { color: colors.onSurface },
        ]}
      >
        {requirement.label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  reqRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
  },
  reqDot: {
    width: 24,
    height: 24,
    borderRadius: 9999,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  reqDotComplete: {
    backgroundColor: 'rgb(34, 197, 94)',
  },
  reqCheck: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  reqLabel: {
    fontSize: 15,
    lineHeight: 20,
    flex: 1,
  },
  reqLabelComplete: {
    textDecorationLine: 'line-through',
  },
});
