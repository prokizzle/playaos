import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Modal, Portal, Text, useTheme } from 'react-native-paper';
import { TEN_PRINCIPLES } from '@/lib/content/ten-principles';

export interface TenPrinciplesModalProps {
  visible: boolean;
  onDismiss: () => void;
}

export default function TenPrinciplesModal({ visible, onDismiss }: TenPrinciplesModalProps) {
  const theme = useTheme();
  return (
    <Portal>
      <Modal
        visible={visible}
        onDismiss={onDismiss}
        contentContainerStyle={[styles.sheet, { backgroundColor: theme.colors.surface }]}
      >
        <Text variant="titleLarge" style={[styles.title, { color: theme.colors.onSurface }]}>
          The 10 Principles
        </Text>
        <ScrollView style={styles.scroll}>
          {TEN_PRINCIPLES.map((p) => (
            <View key={p.title} style={styles.row}>
              <Text variant="titleSmall" style={{ color: theme.colors.onSurface }}>
                {p.title}
              </Text>
              <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                {p.body}
              </Text>
            </View>
          ))}
        </ScrollView>
        <Button mode="contained" onPress={onDismiss} style={styles.closeButton}>
          Close
        </Button>
      </Modal>
    </Portal>
  );
}

const styles = StyleSheet.create({
  sheet: { margin: 16, borderRadius: 16, padding: 16 },
  title: { marginBottom: 12 },
  scroll: { maxHeight: 480 },
  row: { paddingVertical: 8, gap: 4 },
  closeButton: { marginTop: 12 },
});
