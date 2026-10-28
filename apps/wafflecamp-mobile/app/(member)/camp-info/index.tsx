import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text, useTheme } from 'react-native-paper';
import { CAMP_INFO_LINK_ROWS } from '@/lib/camp-info-links';
import { hrefKey } from '@/lib/href-key';

export default function CampInfoHubScreen() {
  const theme = useTheme();
  const cardBg = theme.colors.surface;
  const borderColor = theme.colors.outlineVariant;
  const dividerColor = theme.colors.outlineVariant;
  const iconBackground = theme.colors.primaryContainer;

  return (
    <ScrollView
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.scroll}
      keyboardShouldPersistTaps="handled"
      nestedScrollEnabled
    >
      <View style={[styles.card, { backgroundColor: cardBg, borderColor }]}>
        {CAMP_INFO_LINK_ROWS.map((row, i) => (
          <Pressable
            key={hrefKey(row.route)}
            accessibilityRole="button"
            accessibilityLabel={row.title}
            onPress={() => router.push(row.route)}
            style={({ pressed }) => [
              styles.row,
              i < CAMP_INFO_LINK_ROWS.length - 1 && {
                borderBottomWidth: 1,
                borderBottomColor: dividerColor,
              },
              pressed && { opacity: 0.6 },
            ]}
          >
            <View style={[styles.iconWrap, { backgroundColor: iconBackground }]}>
              <MaterialCommunityIcons
                name={row.icon as keyof typeof MaterialCommunityIcons.glyphMap}
                size={20}
                color={theme.colors.onPrimaryContainer}
              />
            </View>
            <Text style={[styles.title, { color: theme.colors.onSurface }]} numberOfLines={1}>
              {row.title}
            </Text>
            <MaterialCommunityIcons
              name="chevron-right"
              size={20}
              color={theme.colors.onSurfaceVariant}
            />
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingHorizontal: 22,
    paddingTop: 16,
    paddingBottom: 32,
    flexGrow: 1,
  },
  card: {
    borderRadius: 16,
    borderWidth: 2,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 12,
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flex: 1,
    fontWeight: '600',
    fontSize: 16,
  },
});
