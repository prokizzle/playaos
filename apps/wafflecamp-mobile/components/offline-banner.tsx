import type { JSX } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Text, useTheme } from 'react-native-paper';

interface OfflineBannerProps {
  queuedCount: number;
  isOnline?: boolean;
  onReview?: () => void;
}

export function OfflineBanner({
  queuedCount,
  isOnline = false,
  onReview,
}: OfflineBannerProps): JSX.Element {
  const theme = useTheme();
  return (
    <View style={[styles.container, { backgroundColor: theme.colors.secondaryContainer }]}>
      <Text variant="labelMedium" style={{ color: theme.colors.onSecondaryContainer }}>
        {isOnline ? 'Changes are still pending' : "You're offline - showing cached data"}
      </Text>
      {queuedCount > 0 ? (
        <Text variant="bodySmall" style={{ color: theme.colors.onSecondaryContainer }}>
          {queuedCount} change{queuedCount === 1 ? '' : 's'} waiting to sync.
        </Text>
      ) : null}
      {queuedCount > 0 && onReview ? <Button onPress={onReview}>Review changes</Button> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 2,
  },
});
