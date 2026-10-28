import { Image } from 'expo-image';
import {
  BatteryCharging,
  DoorOpen,
  Gift,
  Music,
  Package,
  Refrigerator,
  ShowerHead,
  Umbrella,
  Utensils,
} from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';
import { Card, useTheme } from 'react-native-paper';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { DUES_INFO } from '@/lib/content/camp-info';

/** Icon tile items matching the admin app's dues-cover grid. */
export const DUES_COVER_ITEMS: { label: string; Icon?: typeof BatteryCharging; emoji?: string }[] =
  [
    { label: 'Full Power Grid', Icon: BatteryCharging },
    { label: 'Heated Showers', Icon: ShowerHead },
    { label: 'Porta Potties', Icon: DoorOpen },
    { label: 'Camp Meals', Icon: Utensils },
    { label: 'Waffle Supplies', emoji: '🧇' },
    { label: 'Sound System', Icon: Music },
    { label: 'Chilly Kitchen', Icon: Refrigerator },
    { label: 'Shade Structures', Icon: Umbrella },
    { label: 'W&H Swag', Icon: Gift },
    { label: 'Storage & Transport', Icon: Package },
  ];

interface OverviewStepProps {
  hasPaidBaseDues: boolean;
}

export function OverviewStep({ hasPaidBaseDues }: OverviewStepProps) {
  const { colors } = useTheme();

  return (
    <View style={styles.stepContent}>
      {hasPaidBaseDues && (
        <Card style={styles.successCard}>
          <Card.Content>
            <View style={styles.successContent}>
              <Image
                source={require('@/assets/images/camp/heart-waffle-cat.jpg')}
                style={styles.successImage}
                contentFit="cover"
              />
              <View style={styles.successIcon}>
                <IconSymbol name="checkmark.circle.fill" size={48} color={colors.primary} />
              </View>
              <Text style={[styles.successTitle, { color: colors.onSurface }]}>Dues Paid</Text>
              <Text style={[styles.successBody, { color: colors.onSurfaceVariant }]}>
                Your camp dues are paid. Thank you for supporting Waffles & House! You can continue
                to make an additional payment or upgrade your tier.
              </Text>
            </View>
          </Card.Content>
        </Card>
      )}

      {!hasPaidBaseDues && (
        <Text style={[styles.bodyText, { color: colors.onSurfaceVariant }]}>
          Complete your payment to secure your spot at Waffles & House {new Date().getFullYear()}.
        </Text>
      )}

      {/* What Your Dues Cover */}
      <View style={styles.infoSection}>
        <Text style={[styles.sectionTitle, { color: colors.onSurface }]}>What Your Dues Cover</Text>
        <Text style={[styles.bodyText, { color: colors.onSurfaceVariant }]}>
          Your contribution makes camp possible. Here's what we provide:
        </Text>
        <View style={styles.coverGrid}>
          {DUES_COVER_ITEMS.map(({ label, Icon, emoji }) => (
            <View
              key={label}
              style={[styles.coverTile, { backgroundColor: colors.surfaceVariant }]}
            >
              {Icon ? (
                <Icon size={22} color={colors.primary} />
              ) : (
                <Text style={styles.coverEmoji}>{emoji}</Text>
              )}
              <Text style={[styles.coverLabel, { color: colors.onSurface }]}>{label}</Text>
            </View>
          ))}
        </View>
      </View>

      {/* Financial Assistance */}
      <Card style={[styles.noticeAccent, { borderLeftColor: colors.secondary }]}>
        <Card.Content>
          <View style={styles.noticeRow}>
            <IconSymbol name="info.circle.fill" size={18} color={colors.secondary} />
            <Text style={[styles.noticeTitle, { color: colors.secondary }]}>
              Need Financial Assistance?
            </Text>
          </View>
          <Text style={[styles.noticeMessage, { color: colors.onSurfaceVariant }]}>
            {DUES_INFO.scholarshipNote}
          </Text>
        </Card.Content>
      </Card>

      {/* Nonprofit Note */}
      <Text style={[styles.footnote, { color: colors.outline }]}>{DUES_INFO.nonprofitNote}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stepContent: {
    gap: 12,
  },
  sectionTitle: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '600',
    marginBottom: 6,
  },
  bodyText: {
    fontSize: 15,
    lineHeight: 20,
  },
  footnote: {
    fontSize: 13,
    lineHeight: 18,
  },
  infoSection: {
    marginTop: 8,
  },
  coverGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  coverTile: {
    width: '48%' as any,
    flexGrow: 1,
    alignItems: 'center',
    gap: 8,
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 8,
  },
  coverLabel: {
    fontSize: 12,
    lineHeight: 16,
    textAlign: 'center',
  },
  coverEmoji: {
    fontSize: 22,
  },
  noticeAccent: {
    borderLeftWidth: 4,
  },
  noticeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  noticeTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
  },
  noticeMessage: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 4,
  },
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
