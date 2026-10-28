import { memo } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useTheme } from 'react-native-paper';
import { IconSymbol } from '@/components/ui/icon-symbol';

const SearchInput = memo(function SearchInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (text: string) => void;
}) {
  const theme = useTheme();

  return (
    <View style={styles.searchWrap}>
      <View style={[styles.searchField, { backgroundColor: theme.colors.surfaceVariant }]}>
        <IconSymbol name="magnifyingglass" size={16} color={theme.colors.outline} />
        <TextInput
          placeholder="Search members..."
          placeholderTextColor={theme.colors.outline}
          value={value}
          onChangeText={onChange}
          autoCorrect={false}
          style={[styles.searchInput, { color: theme.colors.onSurface, flex: 1 }]}
        />
        {value.length > 0 && (
          <Pressable onPress={() => onChange('')} hitSlop={8}>
            <IconSymbol name="xmark.circle.fill" size={16} color={theme.colors.outline} />
          </Pressable>
        )}
      </View>
    </View>
  );
});

export { SearchInput };
export default SearchInput;

const styles = StyleSheet.create({
  searchWrap: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 2,
  },
  searchField: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  searchInput: {
    fontSize: 15,
    lineHeight: 20,
    padding: 0,
    margin: 0,
  },
});
