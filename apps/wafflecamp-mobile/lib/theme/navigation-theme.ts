import type { Theme as ExpoNavigationTheme } from 'expo-router/react-navigation';
import type { ColorValue } from 'react-native';
import { adaptNavigationTheme, type MD3Theme } from 'react-native-paper';

type PaperNavigationColors = {
  primary: string;
  background: string;
  card: string;
  text: string;
  border: string;
  notification: string;
};

type PaperNavigationThemeInput = {
  dark: boolean;
  colors: PaperNavigationColors;
  fonts: ExpoNavigationTheme['fonts'];
};

function numberColorToString(value: number): string {
  const alpha = (value >>> 24) & 0xff;
  const red = (value >>> 16) & 0xff;
  const green = (value >>> 8) & 0xff;
  const blue = value & 0xff;

  if (alpha === 0) {
    return 'transparent';
  }

  if (alpha === 255) {
    return `#${[red, green, blue].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
  }

  return `rgba(${red}, ${green}, ${blue}, ${Number((alpha / 255).toFixed(3))})`;
}

function colorToPaperInput(value: ColorValue): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return numberColorToString(value);
  return 'transparent';
}

function toPaperNavigationInput(theme: ExpoNavigationTheme): PaperNavigationThemeInput {
  return {
    dark: theme.dark,
    fonts: theme.fonts,
    colors: {
      primary: colorToPaperInput(theme.colors.primary),
      background: colorToPaperInput(theme.colors.background),
      card: colorToPaperInput(theme.colors.card),
      text: colorToPaperInput(theme.colors.text),
      border: colorToPaperInput(theme.colors.border),
      notification: colorToPaperInput(theme.colors.notification),
    },
  };
}

function mergeAdaptedNavigationTheme(
  base: ExpoNavigationTheme,
  adapted: PaperNavigationThemeInput,
): ExpoNavigationTheme {
  return {
    ...base,
    dark: adapted.dark,
    fonts: adapted.fonts,
    colors: {
      ...base.colors,
      ...adapted.colors,
    },
  };
}

export function adaptExpoRouterNavigationTheme(options: {
  reactNavigationLight: ExpoNavigationTheme;
  reactNavigationDark: ExpoNavigationTheme;
  materialLight: MD3Theme;
  materialDark: MD3Theme;
}): { light: ExpoNavigationTheme; dark: ExpoNavigationTheme } {
  const lightInput = toPaperNavigationInput(options.reactNavigationLight);
  const darkInput = toPaperNavigationInput(options.reactNavigationDark);

  const { LightTheme, DarkTheme } = adaptNavigationTheme({
    reactNavigationLight: lightInput,
    reactNavigationDark: darkInput,
    materialLight: options.materialLight,
    materialDark: options.materialDark,
  });

  return {
    light: mergeAdaptedNavigationTheme(options.reactNavigationLight, {
      ...lightInput,
      colors: LightTheme.colors,
    }),
    dark: mergeAdaptedNavigationTheme(options.reactNavigationDark, {
      ...darkInput,
      colors: DarkTheme.colors,
    }),
  };
}
