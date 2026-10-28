import { StyleSheet, View } from 'react-native';
import { Chip } from 'react-native-paper';

export interface MultiChipGroupProps {
  options: ReadonlyArray<string>;
  value: string[];
  onChange: (value: string[]) => void;
}

function MultiChipGroup({ options, value, onChange }: MultiChipGroupProps) {
  return (
    <View style={styles.row}>
      {options.map((opt) => {
        const selected = value.includes(opt);
        return (
          <Chip
            key={opt}
            selected={selected}
            onPress={() => onChange(selected ? value.filter((v) => v !== opt) : [...value, opt])}
            showSelectedOverlay
          >
            {opt}
          </Chip>
        );
      })}
    </View>
  );
}

MultiChipGroup.serialize = (value: string[]): string => value.join(',');
MultiChipGroup.parse = (value: string | undefined): string[] =>
  value ? value.split(',').filter(Boolean) : [];

export default MultiChipGroup;

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
