import { StyleSheet, View } from 'react-native';
import { DuesTierSelector } from '@/components/dues-tier-selector';
import { S } from '@/lib/theme';

export function SelectTierStep({
  selectedTier,
  onTierChange,
  minTier,
  minTierReason,
  isPending,
  transportMode,
}: {
  selectedTier: any;
  onTierChange: any;
  minTier: any;
  minTierReason?: string;
  isPending?: boolean;
  transportMode?: string | null;
}) {
  return (
    <View style={styles.stepContent}>
      <DuesTierSelector
        selectedTier={selectedTier}
        onTierChange={onTierChange}
        minTier={minTier}
        minTierReason={minTierReason}
        isPending={isPending}
        transportMode={transportMode}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  stepContent: {
    gap: S.md,
  },
});
