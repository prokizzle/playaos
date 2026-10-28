import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button, Modal, Portal, Text, useTheme } from 'react-native-paper';

export interface DateOption {
  value: string;
  label: string;
}

export interface DateGridPickerProps {
  options: ReadonlyArray<DateOption>;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}

export default function DateGridPicker({
  options,
  value,
  onChange,
  placeholder,
}: DateGridPickerProps) {
  const [open, setOpen] = useState(false);
  const theme = useTheme();
  const selectedLabel = options.find((o) => o.value === value)?.label ?? placeholder;
  return (
    <View>
      <Button
        mode="outlined"
        icon="calendar"
        onPress={() => setOpen(true)}
        contentStyle={styles.btnContent}
      >
        {selectedLabel}
      </Button>
      <Portal>
        <Modal
          visible={open}
          onDismiss={() => setOpen(false)}
          contentContainerStyle={[styles.sheet, { backgroundColor: theme.colors.surface }]}
        >
          <Text
            variant="titleMedium"
            style={[styles.sheetTitle, { color: theme.colors.onSurface }]}
          >
            {placeholder}
          </Text>
          {options.map((opt) => (
            <Pressable
              key={opt.value}
              onPress={() => {
                onChange(opt.value);
                setOpen(false);
              }}
              style={({ pressed }) => [
                styles.dateRow,
                {
                  backgroundColor:
                    pressed || value === opt.value ? theme.colors.primaryContainer : 'transparent',
                  borderColor: theme.colors.outlineVariant,
                },
              ]}
            >
              <Text variant="bodyLarge" style={{ color: theme.colors.onSurface }}>
                {opt.label}
              </Text>
            </Pressable>
          ))}
        </Modal>
      </Portal>
    </View>
  );
}

const styles = StyleSheet.create({
  btnContent: { justifyContent: 'flex-start' },
  sheet: { margin: 16, borderRadius: 16, padding: 16, gap: 8 },
  sheetTitle: { marginBottom: 8 },
  dateRow: { padding: 14, borderRadius: 12, borderWidth: 1 },
});
