/**
 * Legacy theme-colors hook bridging to Paper's useTheme().
 * Used by component files that haven't been fully migrated to Paper.
 * New screens should use `useTheme()` from react-native-paper directly.
 */
import { useMemo } from 'react';
import { useTheme } from 'react-native-paper';

export interface ThemeColors {
  background: string;
  backgroundElevated: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  border: string;
  borderLight: string;
  card: string;
  warning: string;
  info: string;
}

export function useThemeColors(): ThemeColors {
  const theme = useTheme();
  const colors = theme.colors;

  return useMemo(
    () => ({
      background: colors.background,
      backgroundElevated: colors.surfaceVariant,
      text: colors.onSurface,
      textSecondary: colors.onSurfaceVariant,
      textTertiary: colors.outline,
      border: colors.outlineVariant,
      borderLight: colors.surfaceVariant,
      card: colors.surface,
      warning: theme.dark ? '#fcd34d' : '#b45309',
      info: theme.dark ? '#93c5fd' : '#2563eb',
    }),
    [
      colors.background,
      colors.surfaceVariant,
      colors.onSurface,
      colors.onSurfaceVariant,
      colors.outline,
      colors.outlineVariant,
      colors.surface,
      theme.dark,
    ],
  );
}
