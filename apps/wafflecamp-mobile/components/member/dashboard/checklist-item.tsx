import { Pressable, StyleSheet, Text } from 'react-native';
import { Button, Checkbox, useTheme } from 'react-native-paper';
import { brandColors } from '@/lib/colors';

interface ChecklistItemProps {
  label: string;
  isComplete: boolean;
  actionLabel?: string;
  onAction?: () => void;
}

export function ChecklistItem({ label, isComplete, actionLabel, onAction }: ChecklistItemProps) {
  const theme = useTheme();
  return (
    <Pressable
      style={styles.checklistRow}
      onPress={!isComplete && onAction ? onAction : undefined}
      disabled={isComplete}
      accessibilityRole="button"
      accessibilityLabel={
        isComplete
          ? `${label}, complete`
          : `${label}, tap to ${actionLabel?.toLowerCase() ?? 'complete'}`
      }
    >
      <Checkbox
        status={isComplete ? 'checked' : 'unchecked'}
        color={brandColors.waffleSuccess}
        disabled
      />
      <Text
        style={[
          styles.bodyMd,
          styles.flex1,
          isComplete
            ? { color: theme.colors.outline, textDecorationLine: 'line-through' }
            : { color: theme.colors.onSurface },
        ]}
      >
        {label}
      </Text>
      {!isComplete && actionLabel && onAction && (
        <Button mode="text" compact onPress={onAction}>
          {actionLabel}
        </Button>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  checklistRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    gap: 4,
  },
  bodyMd: {
    fontSize: 15,
    lineHeight: 20,
  },
  flex1: {
    flex: 1,
  },
});
