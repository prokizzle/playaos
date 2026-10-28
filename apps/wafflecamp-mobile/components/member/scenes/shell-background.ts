import type { MD3Theme } from 'react-native-paper';
import { brandColors } from '@/lib/colors';

export function memberShellBackground(theme: MD3Theme): string {
  return theme.dark ? theme.colors.background : brandColors.memberShellBackgroundLight;
}
