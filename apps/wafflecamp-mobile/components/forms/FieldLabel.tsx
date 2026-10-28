import { StyleSheet, View } from 'react-native';
import { Text, useTheme } from 'react-native-paper';

export interface FieldLabelProps {
  label: string;
  required?: boolean;
  helperText?: string;
  errorText?: string;
}

export default function FieldLabel({ label, required, helperText, errorText }: FieldLabelProps) {
  const theme = useTheme();
  return (
    <View>
      <View style={styles.row}>
        <Text variant="labelMedium" style={{ color: theme.colors.onSurface }}>
          {label}
        </Text>
        {required && (
          <Text variant="labelMedium" style={{ color: theme.colors.error, marginLeft: 2 }}>
            *
          </Text>
        )}
      </View>
      {errorText ? (
        <Text variant="labelSmall" style={{ color: theme.colors.error, marginTop: 2 }}>
          {errorText}
        </Text>
      ) : helperText ? (
        <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 2 }}>
          {helperText}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: 'row', alignItems: 'center' } });
