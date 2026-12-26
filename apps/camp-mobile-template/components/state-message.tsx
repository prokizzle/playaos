import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { brand } from '@/lib/theme';

interface StateMessageProps {
  title: string;
  body?: string;
  loading?: boolean;
  action?: { label: string; onPress(): void };
}

/** Loading, empty, error and setup states share one layout so each screen stays short. */
export function StateMessage({ title, body, loading, action }: StateMessageProps) {
  return (
    <View style={styles.container} accessibilityLiveRegion="polite">
      {loading ? <ActivityIndicator color={brand.accent} /> : null}
      <Text style={styles.title}>{title}</Text>
      {body ? <Text style={styles.body}>{body}</Text> : null}
      {action ? (
        <Pressable
          accessibilityRole="button"
          onPress={action.onPress}
          style={({ pressed }) => [
            styles.button,
            { backgroundColor: brand.accent, opacity: pressed ? 0.8 : 1 },
          ]}
        >
          <Text style={styles.buttonLabel}>{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 24, gap: 12, alignItems: 'center' },
  title: { fontSize: 18, fontWeight: '600', textAlign: 'center' },
  body: { fontSize: 15, color: '#555', textAlign: 'center', lineHeight: 21 },
  button: { marginTop: 8, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 10 },
  buttonLabel: { color: '#fff', fontWeight: '600', fontSize: 16 },
});
