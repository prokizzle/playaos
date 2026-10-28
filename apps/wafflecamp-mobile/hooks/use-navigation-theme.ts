import { Platform } from 'react-native';
import { brandColors } from '@/lib/colors';
import { useThemeColors } from './use-theme-colors';

/**
 * Returns pre-built screenOptions for Stack and Tabs navigators
 * that match the app's color palette in both light and dark mode.
 */
export function useNavigationTheme() {
  const colors = useThemeColors();

  const stackScreenOptions = {
    headerStyle: { backgroundColor: colors.background },
    headerTintColor: colors.text,
    headerShadowVisible: false,
    headerBackTitleVisible: false,
    ...(Platform.OS === 'ios' && {
      headerBlurEffect: 'systemMaterial' as const,
      headerTransparent: true,
    }),
    contentStyle: { backgroundColor: colors.background },
  };

  const tabScreenOptions = {
    headerStyle: { backgroundColor: colors.background },
    headerTintColor: colors.text,
    headerShadowVisible: false,
    tabBarActiveTintColor: brandColors.wafflePrimary,
    tabBarInactiveTintColor: colors.textTertiary,
    tabBarStyle: {
      backgroundColor: colors.background,
      borderTopColor: colors.borderLight,
    },
  };

  return { stackScreenOptions, tabScreenOptions, colors };
}
