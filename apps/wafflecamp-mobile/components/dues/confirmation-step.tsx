import { Image } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';
import { Card, useTheme } from 'react-native-paper';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { brandColors } from '@/lib/colors';

export function ConfirmationStep({ selectedTier }: { selectedTier: string | null }) {
  const { colors } = useTheme();

  return (
    <Card style={styles.successCard}>
      <Card.Content>
        <View style={styles.successContent}>
          <Image
            source={require('@/assets/images/camp/waffotrophy.png')}
            style={styles.successImage}
            contentFit="cover"
          />
          <View style={styles.successIcon}>
            <IconSymbol name="checkmark.circle.fill" size={48} color={brandColors.waffleSuccess} />
          </View>
          <Text style={[styles.successTitle, { color: colors.onSurface }]}>Payment Submitted</Text>
          <Text style={[styles.successBody, { color: colors.onSurfaceVariant }]}>
            You selected the{' '}
            {selectedTier ? selectedTier.charAt(0).toUpperCase() + selectedTier.slice(1) : ''} tier.
            {'\n\n'}
            Your payment is being processed. You'll see the confirmation reflected on your dashboard
            shortly.
          </Text>
        </View>
      </Card.Content>
    </Card>
  );
}

const styles = StyleSheet.create({
  successCard: {
    marginTop: 24,
  },
  successContent: {
    alignItems: 'center',
    gap: 12,
  },
  successImage: {
    width: 120,
    height: 120,
    borderRadius: 14,
  },
  successIcon: {
    marginTop: 6,
  },
  successTitle: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '600',
  },
  successBody: {
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    paddingHorizontal: 24,
  },
});
