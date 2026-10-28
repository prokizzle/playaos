import { type JSX, useMemo } from 'react';
import { Text, useTheme } from 'react-native-paper';

interface LastUpdatedLabelProps {
  updatedAt?: number;
  label?: string;
}

function formatUpdatedAt(updatedAt: number, label: string): string {
  const timestamp = new Date(updatedAt);
  return `${label} ${timestamp.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  })}`;
}

export function LastUpdatedLabel({
  updatedAt,
  label = 'Last updated',
}: LastUpdatedLabelProps): JSX.Element | null {
  const theme = useTheme();
  const formattedLabel = useMemo(() => {
    if (!updatedAt) {
      return null;
    }
    return formatUpdatedAt(updatedAt, label);
  }, [updatedAt, label]);

  if (!formattedLabel) {
    return null;
  }

  return (
    <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>
      {formattedLabel}
    </Text>
  );
}
