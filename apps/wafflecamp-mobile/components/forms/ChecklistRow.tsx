import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from 'react-native-paper';

export interface ChecklistRowProps {
  children: ReactNode;
}

export default function ChecklistRow({ children }: ChecklistRowProps) {
  const theme = useTheme();
  return (
    <View style={styles.row}>
      <View style={[styles.dot, { backgroundColor: theme.colors.primary }]} />
      <View style={styles.body}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, marginTop: 7 },
  body: { flex: 1 },
});
