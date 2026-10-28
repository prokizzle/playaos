import {
  Pressable,
  ScrollView,
  type StyleProp,
  StyleSheet,
  View,
  type ViewStyle,
} from 'react-native';
import { Text, useTheme } from 'react-native-paper';
import { brandColors } from '@/lib/colors';
import { stampedColors, stampedPressed } from '@/lib/design-tokens';

interface StampedChipProps {
  label: string;
  active: boolean;
  onPress: () => void;
  testID?: string;
}

/**
 * Filter chip in the stamped style.
 * Active = yellow-bright fill + 2px black border + 2px hard shadow.
 * Inactive = transparent with thin border.
 */
export function StampedChip({ label, active, onPress, testID }: StampedChipProps) {
  const theme = useTheme();
  const borderColor = theme.dark ? theme.colors.outline : brandColors.ink;

  return (
    <Pressable
      onPress={onPress}
      testID={testID}
      accessibilityRole="radio"
      accessibilityState={{ selected: active }}
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.chip,
        {
          borderColor: active
            ? borderColor
            : theme.dark
              ? theme.colors.outlineVariant
              : '#0b0b0b26',
        },
        active && {
          backgroundColor: theme.dark ? theme.colors.primaryContainer : stampedColors.yellowBright,
          shadowColor: borderColor,
          shadowOffset: { width: 2, height: 2 },
          shadowOpacity: 1,
          shadowRadius: 0,
          elevation: 2,
        },
        active && pressed && stampedPressed(),
      ]}
    >
      <Text
        variant="labelMedium"
        style={[
          styles.label,
          {
            color: active
              ? theme.dark
                ? theme.colors.onPrimaryContainer
                : brandColors.ink
              : theme.colors.onSurface,
            fontWeight: '600',
          },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

interface ChipRowProps<T extends string> {
  options: ReadonlyArray<readonly [T, string]>;
  value: T;
  onChange: (value: T) => void;
  contentContainerStyle?: StyleProp<ViewStyle>;
}

/**
 * Horizontal scrollable row of stamped chips.
 * Used by Crew (All/Attending/Near me), Plan (filter), Burn (scope).
 */
export function StampedChipRow<T extends string>({
  options,
  value,
  onChange,
  contentContainerStyle,
}: ChipRowProps<T>) {
  return (
    <ScrollView
      horizontal
      style={styles.rowScroll}
      accessibilityRole="radiogroup"
      keyboardShouldPersistTaps="handled"
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={[styles.row, contentContainerStyle]}
    >
      {options.map(([v, l]) => (
        <View key={v} style={styles.chipWrap}>
          <StampedChip label={l} active={value === v} onPress={() => onChange(v)} />
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  rowScroll: {
    flexGrow: 0,
    flexShrink: 0,
  },
  row: {
    paddingHorizontal: 22,
    paddingBottom: 12,
  },
  chipWrap: {
    marginRight: 8,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 2,
    backgroundColor: 'transparent',
  },
  label: {
    letterSpacing: 0.2,
  },
});
