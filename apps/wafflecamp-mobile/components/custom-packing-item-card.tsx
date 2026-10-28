import { useCallback } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Checkbox, Chip, useTheme } from 'react-native-paper';
import { IconSymbol } from '@/components/ui/icon-symbol';
import type { CustomPackingItem } from '@/types/packing';

const STATUS_STYLES: Record<string, { bg: string; text: string }> = {
  review: { bg: '#f3f4f6', text: '#4b5563' },
  camp_has: { bg: '#dbeafe', text: '#1d4ed8' },
  have: { bg: '#dcfce7', text: '#15803d' },
  need: { bg: '#ffedd5', text: '#c2410c' },
  packed: { bg: '#dcfce7', text: '#15803d' },
};

const STATUS_LABELS: Record<string, string> = {
  review: 'Review',
  camp_has: 'Camp Has',
  have: 'Have',
  need: 'Need',
  packed: 'Packed',
};

interface CustomPackingItemCardProps {
  item: CustomPackingItem;
  onStatusPress: (id: string, currentStatus: string) => void;
  onStatusChange: (id: string, status: string) => void;
  onDelete: (id: string) => void;
}

export function CustomPackingItemCard({
  item,
  onStatusPress,
  onStatusChange,
  onDelete,
}: CustomPackingItemCardProps) {
  const { colors } = useTheme();

  const isPacked = item.status === 'packed';
  const isHave = item.status === 'have';
  const displayStatus = isPacked ? 'have' : item.status;
  const statusLabel = STATUS_LABELS[displayStatus] ?? 'Review';
  const statusStyle = STATUS_STYLES[displayStatus] ?? STATUS_STYLES.review;

  const handlePackedToggle = useCallback(() => {
    onStatusChange(item.id, isPacked ? 'have' : 'packed');
  }, [item.id, isPacked, onStatusChange]);

  const handleDropdownPress = useCallback(() => {
    onStatusPress(item.id, displayStatus);
  }, [item.id, displayStatus, onStatusPress]);

  const handleDelete = useCallback(() => {
    onDelete(item.id);
  }, [item.id, onDelete]);

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.outlineVariant },
        isPacked && styles.cardPacked,
      ]}
    >
      {/* Row 1: Item name + custom badge + delete */}
      <View style={styles.headerRow}>
        <View style={styles.nameWrap}>
          {isPacked && <Text style={styles.checkmark}>{'✓ '}</Text>}
          <Text
            style={[styles.name, { color: colors.onSurface }, isPacked && styles.namePacked]}
            numberOfLines={2}
          >
            {item.name}
          </Text>
        </View>
        <View style={styles.headerRight}>
          <Chip
            compact
            style={{ backgroundColor: '#e0e7ff' }}
            textStyle={{ color: '#4338ca', fontSize: 11 }}
          >
            My Item
          </Chip>
          <Pressable
            onPress={handleDelete}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Delete item"
          >
            <IconSymbol name="xmark.circle.fill" size={20} color={colors.outline} />
          </Pressable>
        </View>
      </View>

      {/* Bottom row: status dropdown + packed checkbox */}
      <View style={styles.bottomRow}>
        <Pressable
          onPress={handleDropdownPress}
          style={[styles.statusBtn, { backgroundColor: statusStyle.bg }]}
          accessibilityRole="button"
          accessibilityLabel={`Status: ${statusLabel}. Tap to change.`}
        >
          <Text style={[styles.statusLabel, { color: statusStyle.text }]}>{statusLabel}</Text>
          <IconSymbol name="chevron.right" size={12} color={statusStyle.text} />
        </Pressable>

        {(isHave || isPacked) && (
          <View style={styles.packedRow}>
            <Checkbox
              status={isPacked ? 'checked' : 'unchecked'}
              onPress={handlePackedToggle}
              color="rgb(34, 197, 94)"
            />
            <Text style={{ color: colors.onSurface, fontSize: 14 }}>Packed</Text>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 16,
    marginHorizontal: 16,
    marginBottom: 12,
  },
  cardPacked: {
    opacity: 0.5,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  nameWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    flexShrink: 1,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  checkmark: {
    color: 'rgb(34, 197, 94)',
    fontSize: 17,
    fontWeight: '700',
  },
  name: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '600',
    flexShrink: 1,
  },
  namePacked: {
    textDecorationLine: 'line-through',
  },
  bottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
  },
  packedRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
  },
  statusLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
});
