import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useCallback, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { Button, TextInput } from 'react-native-paper';
import { formatBirthdayDisplay, parseBirthdayOrDefault, toIsoDate } from '@/lib/birthday';

const IS_IOS = Platform.OS === 'ios';

export interface BirthdayFieldProps {
  /** Stored value as YYYY-MM-DD, or '' when unset. */
  value: string;
  /** Called with a YYYY-MM-DD string — the picker cannot produce anything else. */
  onChange: (value: string) => void;
  label?: string;
}

/**
 * Birthday entry via the native date picker. Typing a date by hand was the
 * single largest source of rejected drafts (the server wants YYYY-MM-DD), so
 * the field is read-only and the picker is the only way to set it. The picker
 * also caps at today, which removes future-date errors entirely.
 */
export default function BirthdayField({ value, onChange, label = 'Birthday' }: BirthdayFieldProps) {
  const [isPickerOpen, setIsPickerOpen] = useState(false);

  const handleChange = useCallback(
    (event: DateTimePickerEvent, selected?: Date) => {
      // Android resolves its dialog in a single event — 'set' or 'dismissed' —
      // so the picker unmounts either way. iOS renders the spinner inline and
      // emits 'set' on every scroll notch (never 'dismissed'), so closing here
      // would collapse the picker mid-scroll; Done closes it instead.
      if (!IS_IOS) setIsPickerOpen(false);
      if (event.type === 'dismissed' || !selected) return;
      onChange(toIsoDate(selected));
    },
    [onChange],
  );

  return (
    <View>
      <Pressable
        onPress={() => setIsPickerOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={
          value ? `${label}, ${formatBirthdayDisplay(value)}` : `${label}, not set`
        }
        accessibilityHint="Opens a date picker"
      >
        <TextInput
          mode="outlined"
          label={label}
          value={formatBirthdayDisplay(value)}
          placeholder="Tap to choose"
          editable={false}
          pointerEvents="none"
          // The surrounding Pressable owns the touch: this TextInput is
          // pointerEvents="none", so an icon press handler could never fire.
          right={<TextInput.Icon icon="cake-variant-outline" />}
        />
      </Pressable>
      {isPickerOpen && (
        <>
          <DateTimePicker
            value={parseBirthdayOrDefault(value)}
            mode="date"
            display="spinner"
            maximumDate={new Date()}
            onChange={handleChange}
          />
          {IS_IOS && (
            <Button
              testID="birthday-picker-done"
              onPress={() => setIsPickerOpen(false)}
              accessibilityLabel="Done choosing birthday"
            >
              Done
            </Button>
          )}
        </>
      )}
    </View>
  );
}
