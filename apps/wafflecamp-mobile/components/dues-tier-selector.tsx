import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from 'react-native-paper';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { brandColors } from '@/lib/colors';
import {
  DUES_TIERS,
  type DuesTier,
  type DuesTierInfo,
  isTierAllowedForTransport,
} from '@/lib/content/camp-info';
import { formatCurrency } from '@/lib/utils';

interface DuesTierSelectorProps {
  selectedTier: DuesTier | null;
  onTierChange: (tier: DuesTier) => void;
  minTier?: DuesTier | null;
  minTierReason?: string;
  isPending?: boolean;
  transportMode?: string | null;
}

export function DuesTierSelector({
  selectedTier,
  onTierChange,
  minTier,
  minTierReason,
  isPending,
  transportMode,
}: DuesTierSelectorProps) {
  return (
    <View style={styles.container}>
      {minTier && minTierReason && (
        <View style={styles.notice}>
          <Text style={styles.noticeTitle}>Tier Restriction</Text>
          <Text style={styles.noticeMessage}>{minTierReason}</Text>
        </View>
      )}

      <View style={styles.list}>
        {DUES_TIERS.map((tier) => {
          return (
            <TierCard
              key={tier.id}
              tier={tier}
              name={tier.name}
              guideline={tier.guideline}
              body={tier.description}
              isSelected={selectedTier === tier.id}
              isDisabled={!isTierAllowedForTransport(tier.id, transportMode)}
              onPress={() => onTierChange(tier.id)}
            />
          );
        })}
      </View>
    </View>
  );
}

interface TierCardProps {
  tier: DuesTierInfo;
  name: string;
  guideline: string;
  body?: string;
  isSelected: boolean;
  isDisabled: boolean;
  onPress: () => void;
}

function TierCard({ tier, name, guideline, body, isSelected, isDisabled, onPress }: TierCardProps) {
  const theme = useTheme();

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      style={[
        styles.card,
        { borderColor: theme.colors.outlineVariant },
        isSelected && {
          borderColor: theme.colors.primary,
          backgroundColor: theme.colors.primaryContainer,
        },
        isDisabled && styles.cardDisabled,
      ]}
    >
      <View style={styles.cardContent}>
        <View style={styles.cardHeader}>
          <View style={styles.cardTitleRow}>
            <Text style={[styles.tierName, { color: theme.colors.onSurface }]}>{name}</Text>
            <Text style={styles.tierAmount}>{formatCurrency(tier.amount)}</Text>
          </View>
          {isSelected && (
            <View style={styles.checkBadge}>
              <IconSymbol name="checkmark" size={14} color="white" />
            </View>
          )}
        </View>

        <Text style={[styles.tierGuideline, { color: theme.colors.outline }]}>{guideline}</Text>
        {body && (
          <Text style={[styles.tierBody, { color: theme.colors.onSurfaceVariant }]}>
            {body.trim()}
          </Text>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 8,
  },
  list: {
    gap: 8,
  },
  card: {
    borderWidth: 2,
    borderRadius: 10,
  },
  cardDisabled: {
    opacity: 0.4,
  },
  cardContent: {
    padding: 12,
    gap: 4,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  cardTitleRow: {
    flex: 1,
    gap: 4,
  },
  checkBadge: {
    backgroundColor: brandColors.wafflePrimary,
    borderRadius: 9999,
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  tierName: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '700',
  },
  tierAmount: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '600',
    color: brandColors.wafflePrimaryText,
  },
  tierGuideline: {
    fontSize: 12,
    lineHeight: 16,
    fontStyle: 'italic',
  },
  tierBody: {
    fontSize: 14,
    lineHeight: 19,
    marginTop: 4,
  },
  notice: {
    borderRadius: 8,
    borderLeftWidth: 4,
    borderLeftColor: '#f97316',
    backgroundColor: '#fff7ed',
    padding: 12,
  },
  noticeTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: '#f97316',
  },
  noticeMessage: {
    fontSize: 13,
    lineHeight: 18,
    color: '#4b5563',
    marginTop: 2,
  },
});
