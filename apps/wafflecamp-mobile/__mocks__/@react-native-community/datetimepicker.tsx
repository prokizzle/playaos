import { Pressable, Text } from 'react-native';

export type DateTimePickerEvent = {
  type: 'set' | 'dismissed';
  nativeEvent: { timestamp?: number };
};

interface MockDateTimePickerProps {
  value: Date;
  maximumDate?: Date;
  onChange?: (event: DateTimePickerEvent, date?: Date) => void;
}

/**
 * Stand-in for the native picker: renders a pressable that reports its current
 * `value` back through `onChange`, so tests can assert the emitted date string.
 */
export default function DateTimePicker({ value, onChange }: MockDateTimePickerProps) {
  return (
    <Pressable
      testID="date-picker"
      onPress={() => onChange?.({ type: 'set', nativeEvent: { timestamp: value.getTime() } }, value)}
    >
      <Text>{value.toISOString()}</Text>
    </Pressable>
  );
}
