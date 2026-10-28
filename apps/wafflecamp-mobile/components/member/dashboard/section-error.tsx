import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from 'react-native-paper';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { brandColors } from '@/lib/colors';

export function SectionError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const theme = useTheme();
  return (
    <View style={styles.sectionError}>
      <IconSymbol size={14} name="exclamationmark.triangle.fill" color={brandColors.waffleError} />
      <Text style={[styles.bodySm, { color: theme.colors.outline, flex: 1 }]}>{message}</Text>
      {onRetry && (
        <Pressable
          onPress={onRetry}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Retry loading"
        >
          <Text
            style={[styles.bodySm, { color: brandColors.wafflePrimaryText, fontWeight: '500' }]}
          >
            Retry
          </Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  sectionError: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 6,
  },
  bodySm: {
    fontSize: 13,
    lineHeight: 18,
  },
});
