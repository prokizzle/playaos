import { Image } from 'expo-image';
import { useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button, Card, useTheme } from 'react-native-paper';
import { IconSymbol } from '@/components/ui/icon-symbol';
import type { ScholarshipInfo } from '@/hooks/use-pay-dues-data';
import { openUrl } from '@/lib/browser';
import { brandColors } from '@/lib/colors';
import { GIVEBUTTER_CHECKOUT_HELP } from '@/lib/content/camp-info';
import { logger } from '@/lib/logger';
import { URLS } from '@/lib/urls';
import { useToastStore } from '@/stores/toast-store';

export function PaymentStep({
  widgetId,
  scholarship,
}: {
  widgetId: string;
  scholarship: ScholarshipInfo | null;
}) {
  const { colors } = useTheme();
  const checkoutUrl = URLS.adminCheckout(widgetId);

  const openCheckout = useCallback(async () => {
    try {
      await openUrl(checkoutUrl);
    } catch (e) {
      logger.captureException(e, { context: 'pay-dues-checkout' });
      useToastStore.getState().showToast('error', 'Unable to open payment page. Please try again.');
    }
  }, [checkoutUrl]);

  return (
    <View style={styles.stepContent}>
      <Image
        source={require('@/assets/images/camp/waffolympics.jpg')}
        style={styles.paymentImage}
        contentFit="contain"
      />

      {/* Scholarship banner */}
      {scholarship && (
        <Card style={styles.scholarshipCard}>
          <Card.Content>
            <View style={styles.scholarshipRow}>
              <IconSymbol name="gift.fill" size={20} color={brandColors.waffleSuccess} />
              <Text style={[styles.scholarshipTitle, { color: colors.onSurface }]}>
                Scholarship Applied
              </Text>
            </View>
            <Text style={[styles.scholarshipBody, { color: colors.onSurfaceVariant }]}>
              You have a ${scholarship.discountAmount} scholarship. Enter this promo code at
              checkout:
            </Text>
            <View style={[styles.promoCodeBox, { backgroundColor: colors.surfaceVariant }]}>
              <Text style={[styles.promoCode, { color: colors.onSurface }]} selectable>
                {scholarship.promoCode}
              </Text>
            </View>
          </Card.Content>
        </Card>
      )}

      {/* Checkout Help */}
      <Card style={styles.helpCard}>
        <Card.Title title={GIVEBUTTER_CHECKOUT_HELP.title} titleNumberOfLines={0} />
        <Card.Content>
          {GIVEBUTTER_CHECKOUT_HELP.steps.map((step, index) => (
            <Text key={index} style={[styles.bulletItem, { color: colors.onSurface }]}>
              {index + 1}. {step}
            </Text>
          ))}
          {scholarship && (
            <Text style={[styles.bulletItem, { color: colors.onSurface }]}>
              {GIVEBUTTER_CHECKOUT_HELP.steps.length + 1}.{' '}
              {GIVEBUTTER_CHECKOUT_HELP.scholarshipReminder}
            </Text>
          )}
        </Card.Content>
      </Card>

      <Button mode="contained" onPress={openCheckout}>
        Checkout
      </Button>
    </View>
  );
}

const styles = StyleSheet.create({
  stepContent: {
    gap: 12,
  },
  bulletItem: {
    fontSize: 15,
    lineHeight: 20,
    paddingVertical: 4,
  },
  paymentImage: {
    width: '100%',
    height: 300,
    borderRadius: 10,
  },
  helpCard: {},
  scholarshipCard: {
    borderLeftWidth: 4,
    borderLeftColor: brandColors.waffleSuccess,
  },
  scholarshipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  scholarshipTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  scholarshipBody: {
    fontSize: 14,
    lineHeight: 20,
    marginTop: 6,
  },
  promoCodeBox: {
    alignSelf: 'flex-start',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 6,
    marginTop: 8,
  },
  promoCode: {
    fontSize: 18,
    fontWeight: '700',
    fontFamily: 'monospace',
    letterSpacing: 1,
  },
});
