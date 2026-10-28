import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Checkbox, useTheme } from 'react-native-paper';
import { IconSymbol } from '@/components/ui/icon-symbol';
import type { PackingItem } from '@/types/packing';

const PRIORITY_LABELS: Record<string, string> = {
  must: 'Must Have',
  nice: 'Nice to Have',
  optional: 'Optional',
};

interface NeedListCardProps {
  item: PackingItem;
  categoryName: string;
  onMarkHave: (itemId: string) => void;
}

export function NeedListCard({ item, categoryName, onMarkHave }: NeedListCardProps) {
  const { colors } = useTheme();
  const [notesExpanded, setNotesExpanded] = useState(false);

  const handleCheck = useCallback(() => {
    onMarkHave(item.id);
  }, [item.id, onMarkHave]);

  const priorityLabel = PRIORITY_LABELS[item.priority] ?? item.priority;
  const hasNotes = !!item.notes;

  return (
    <View
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.outlineVariant }]}
    >
      <View style={styles.row}>
        {/* Checkbox */}
        <Checkbox status="unchecked" onPress={handleCheck} color="rgb(34, 197, 94)" />

        {/* Name + subtitle */}
        <View style={styles.content}>
          <Text style={[styles.name, { color: colors.onSurface }]}>{item.name}</Text>
          <Text style={[styles.subtitle, { color: colors.outline }]}>
            {categoryName} · {priorityLabel}
          </Text>
        </View>

        {/* Chevron for notes */}
        {hasNotes && (
          <Pressable onPress={() => setNotesExpanded((e) => !e)} hitSlop={8}>
            <IconSymbol
              name="chevron.right"
              size={16}
              color={colors.outline}
              style={notesExpanded ? styles.chevronOpen : undefined}
            />
          </Pressable>
        )}
      </View>

      {/* Expanded notes */}
      {hasNotes && notesExpanded && (
        <Text style={[styles.notes, { color: colors.onSurfaceVariant }]}>{item.notes}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 10,
    borderWidth: 1,
    padding: 16,
    marginHorizontal: 16,
    marginBottom: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  content: {
    flex: 1,
  },
  name: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 4,
  },
  chevronOpen: {
    transform: [{ rotate: '90deg' }],
  },
  notes: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 8,
    paddingLeft: 36, // align with text after checkbox
  },
});
