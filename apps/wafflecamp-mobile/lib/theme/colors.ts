import { MD3DarkTheme, MD3LightTheme, type MD3Theme } from 'react-native-paper';

export type CampThemeColors = MD3Theme['colors'] & {
  surfaceWarm: string;
  dangerContainer: string;
  onDangerContainer: string;
  successContainer: string;
  onSuccessContainer: string;
  borderSubtle: string;
  divider: string;
  successText: string;
};

export type CampTheme = MD3Theme & { colors: CampThemeColors };

export const campLightTheme: CampTheme = {
  ...MD3LightTheme,
  colors: {
    ...MD3LightTheme.colors,
    primary: '#b45309',
    onPrimary: '#ffffff',
    primaryContainer: '#fef3c7',
    onPrimaryContainer: '#451a03',
    secondary: '#365314',
    onSecondary: '#ffffff',
    secondaryContainer: '#ecfccb',
    onSecondaryContainer: '#1a2e05',
    tertiary: '#1d4ed8',
    onTertiary: '#ffffff',
    tertiaryContainer: '#dbeafe',
    onTertiaryContainer: '#1e3a8a',
    surfaceWarm: '#fffbeb',
    dangerContainer: '#fee2e2',
    onDangerContainer: '#7f1d1d',
    successContainer: '#dcfce7',
    onSuccessContainer: '#14532d',
    borderSubtle: '#0b0b0b1f',
    divider: '#0b0b0b0f',
    successText: '#22c55e',
  },
};

export const campDarkTheme: CampTheme = {
  ...MD3DarkTheme,
  colors: {
    ...MD3DarkTheme.colors,
    primary: '#fcd34d',
    onPrimary: '#451a03',
    primaryContainer: '#451a03',
    onPrimaryContainer: '#fef3c7',
    secondary: '#bef264',
    onSecondary: '#1a2e05',
    secondaryContainer: '#365314',
    onSecondaryContainer: '#ecfccb',
    tertiary: '#93c5fd',
    onTertiary: '#1e3a8a',
    tertiaryContainer: '#1e3a8a',
    onTertiaryContainer: '#dbeafe',
    surfaceWarm: '#1c1917',
    dangerContainer: '#7f1d1d',
    onDangerContainer: '#fee2e2',
    successContainer: '#14532d',
    onSuccessContainer: '#dcfce7',
    borderSubtle: MD3DarkTheme.colors.outlineVariant,
    divider: '#ffffff10',
    successText: '#4ade80',
  },
};
