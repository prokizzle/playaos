import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Checkbox, Chip, useTheme } from 'react-native-paper';
import { IconSymbol } from '@/components/ui/icon-symbol';
import type { CampThemeColors } from '@/lib/theme/colors';
import type { MemberPackingStatus, PackingItem } from '@/types/packing';

/** Statuses available in the dropdown (excludes 'packed' which is a checkbox) */
const STATUS_OPTIONS = [
  { value: 'review', label: 'Review' },
  { value: 'camp_has', label: 'Camp Has' },
  { value: 'have', label: 'Have' },
  { value: 'need', label: 'Need' },
] as const;

const PRIORITY_LABELS: Record<string, string> = {
  must: 'Must Have',
  nice: 'Nice to Have',
  optional: 'Optional',
};

interface PackingItemCardProps {
  item: PackingItem;
  memberStatus?: MemberPackingStatus;
  onStatusChange: (itemId: string, status: string) => void;
  onStatusPress: (itemId: string, currentStatus: string) => void;
}

export function PackingItemCard({
  item,
  memberStatus,
  onStatusChange,
  onStatusPress,
}: PackingItemCardProps) {
  const theme = useTheme();
  const colors = theme.colors as unknown as CampThemeColors;
  const [notesExpanded, setNotesExpanded] = useState(false);

  const STATUS_STYLES: Record<string, { bg: string; text: string }> = {
    review: { bg: colors.surfaceVariant, text: colors.onSurfaceVariant },
    camp_has: { bg: colors.tertiaryContainer, text: colors.onTertiaryContainer },
    have: { bg: colors.successContainer, text: colors.onSuccessContainer },
    need: { bg: colors.primaryContainer, text: colors.onPrimaryContainer },
    packed: { bg: colors.successContainer, text: colors.onSuccessContainer },
  };

  const PRIORITY_COLORS: Record<string, { bg: string; text: string }> = {
    must: { bg: colors.dangerContainer, text: colors.onDangerContainer },
    nice: { bg: colors.primaryContainer, text: colors.onPrimaryContainer },
    optional: { bg: colors.surfaceVariant, text: colors.onSurfaceVariant },
  };

  const status = memberStatus?.status ?? 'review';
  const isPacked = status === 'packed';
  const isHave = status === 'have';

  // Display status: 'packed' shows as 'Have' in the dropdown
  const displayStatus = isPacked ? 'have' : status;
  const statusLabel = STATUS_OPTIONS.find((s) => s.value === displayStatus)?.label ?? 'Review';
  const statusStyle = STATUS_STYLES[displayStatus] ?? STATUS_STYLES.review;

  const handlePackedToggle = useCallback(() => {
    onStatusChange(item.id, isPacked ? 'have' : 'packed');
  }, [item.id, isPacked, onStatusChange]);

  const handleDropdownPress = useCallback(() => {
    onStatusPress(item.id, displayStatus);
  }, [item.id, displayStatus, onStatusPress]);

  const priorityColor = PRIORITY_COLORS[item.priority];
  const priorityLabel = PRIORITY_LABELS[item.priority];

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.outlineVariant },
        isPacked && styles.cardPacked,
      ]}
    >
      {/* Row 1: Item name + priority badge */}
      <View style={styles.headerRow}>
        <View style={styles.nameWrap}>
          {isPacked && <Text style={[styles.checkmark, { color: colors.secondary }]}>✓ </Text>}
          <Text
            style={[styles.name, { color: colors.onSurface }, isPacked && styles.namePacked]}
            numberOfLines={2}
          >
            {item.name}
          </Text>
        </View>
        {priorityLabel && (
          <Chip
            compact
            style={{ backgroundColor: priorityColor.bg }}
            textStyle={{ color: priorityColor.text, fontSize: 11 }}
          >
            {priorityLabel}
          </Chip>
        )}
      </View>

      {/* Notes (expandable) */}
      {item.notes && (
        <Pressable onPress={() => setNotesExpanded((e) => !e)} style={styles.notesWrap}>
          <Text
            style={[styles.notes, { color: colors.onSurfaceVariant }]}
            numberOfLines={notesExpanded ? undefined : 2}
          >
            {item.notes}
          </Text>
          <Text style={[styles.notesToggle, { color: colors.outline }]}>
            {notesExpanded ? 'Show less' : 'Show more'}
          </Text>
        </Pressable>
      )}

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
              color={colors.secondary}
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
  checkmark: {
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
  notesWrap: {
    marginTop: 8,
  },
  notes: {
    fontSize: 13,
    lineHeight: 18,
  },
  notesToggle: {
    fontSize: 12,
    marginTop: 4,
    fontWeight: '500',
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
