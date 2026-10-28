import { StyleSheet, View } from 'react-native';
import { Chip } from 'react-native-paper';

export interface ChipOption {
  value: string;
  label: string;
}

export interface ChipGroupProps {
  options: ReadonlyArray<ChipOption>;
  value: string;
  onChange: (value: string) => void;
}

export default function ChipGroup({ options, value, onChange }: ChipGroupProps) {
  return (
    <View style={styles.row}>
      {options.map((opt) => (
        <Chip
          key={opt.value}
          selected={value.toLowerCase() === opt.value.toLowerCase()}
          onPress={() => onChange(opt.value)}
          showSelectedOverlay
        >
          {opt.label}
        </Chip>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
