import { StyleSheet, Text, View } from 'react-native';

import { brand } from '@/lib/theme';

export function CampHeader({ subtitle }: { subtitle?: string | null }) {
  return (
    <View style={[styles.header, { borderLeftColor: brand.accent }]}>
      <Text style={styles.name} accessibilityRole="header">
        {brand.campName}
      </Text>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { borderLeftWidth: 4, paddingLeft: 12, marginBottom: 16 },
  name: { fontSize: 26, fontWeight: '700' },
  subtitle: { fontSize: 15, color: '#555', marginTop: 4 },
});
