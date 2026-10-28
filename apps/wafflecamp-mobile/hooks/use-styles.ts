import { useMemo } from 'react';
import { type ThemeColors, useThemeColors } from '@/hooks/use-theme-colors';

type StyleFactory<TStyles> = (colors: ThemeColors) => TStyles;

export function useStyles<TStyles>(factory: StyleFactory<TStyles>): TStyles {
  const colors = useThemeColors();

  return useMemo(() => factory(colors), [factory, colors]);
}
