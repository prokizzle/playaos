import type { Theme as ExpoNavigationTheme } from 'expo-router/react-navigation';
import type { ColorValue } from 'react-native';
import { describe, expect, it } from 'vitest';
import { campDarkTheme, campLightTheme } from '@/lib/theme/colors';
import { adaptExpoRouterNavigationTheme } from '@/lib/theme/navigation-theme';

const navigationFonts: ExpoNavigationTheme['fonts'] = {
  regular: { fontFamily: 'System', fontWeight: '400' },
  medium: { fontFamily: 'System', fontWeight: '500' },
  bold: { fontFamily: 'System', fontWeight: '600' },
  heavy: { fontFamily: 'System', fontWeight: '700' },
};

const navigationLight: ExpoNavigationTheme = {
  dark: false,
  fonts: navigationFonts,
  colors: {
    primary: 'rgb(0, 122, 255)',
    background: 'rgb(242, 242, 242)',
    card: 'rgb(255, 255, 255)',
    text: 'rgb(28, 28, 30)',
    border: 'rgb(216, 216, 216)',
    notification: 'rgb(255, 59, 48)',
  },
};

const navigationDark: ExpoNavigationTheme = {
  dark: true,
  fonts: navigationFonts,
  colors: {
    primary: 'rgb(10, 132, 255)',
    background: 'rgb(1, 1, 1)',
    card: 'rgb(18, 18, 18)',
    text: 'rgb(229, 229, 231)',
    border: 'rgb(39, 39, 41)',
    notification: 'rgb(255, 69, 58)',
  },
};

describe('adaptExpoRouterNavigationTheme', () => {
  it('maps material colors into adapted navigation themes and preserves fonts', () => {
    const { light, dark } = adaptExpoRouterNavigationTheme({
      reactNavigationLight: navigationLight,
      reactNavigationDark: navigationDark,
      materialLight: campLightTheme,
      materialDark: campDarkTheme,
    });

    expect(light.dark).toBe(false);
    expect(dark.dark).toBe(true);
    expect(light.colors.primary).toBe(campLightTheme.colors.primary);
    expect(dark.colors.primary).toBe(campDarkTheme.colors.primary);
    expect(light.fonts).toBe(navigationFonts);
    expect(dark.fonts).toBe(navigationFonts);
  });

  it('uses material primary when the base token is a platform ColorValue object', () => {
    const platformPrimary = { semantic: 'link' } as unknown as ColorValue;
    const customLight: ExpoNavigationTheme = {
      ...navigationLight,
      colors: { ...navigationLight.colors, primary: platformPrimary },
    };

    const { light } = adaptExpoRouterNavigationTheme({
      reactNavigationLight: customLight,
      reactNavigationDark: navigationDark,
      materialLight: campLightTheme,
      materialDark: campDarkTheme,
    });

    expect(light.colors.primary).toBe(campLightTheme.colors.primary);
  });

  it('converts numeric ColorValue tokens to hex before adapting', () => {
    const numericPrimary = 0xff00ff as unknown as ColorValue;
    const customLight: ExpoNavigationTheme = {
      ...navigationLight,
      colors: { ...navigationLight.colors, primary: numericPrimary },
    };

    const { light } = adaptExpoRouterNavigationTheme({
      reactNavigationLight: customLight,
      reactNavigationDark: navigationDark,
      materialLight: campLightTheme,
      materialDark: campDarkTheme,
    });

    expect(light.colors.primary).toBe(campLightTheme.colors.primary);
  });

  it('converts fully transparent numeric tokens to transparent', () => {
    const transparentPrimary = 0x00ff0000 as unknown as ColorValue;
    const customLight: ExpoNavigationTheme = {
      ...navigationLight,
      colors: { ...navigationLight.colors, primary: transparentPrimary },
    };

    const { light } = adaptExpoRouterNavigationTheme({
      reactNavigationLight: customLight,
      reactNavigationDark: navigationDark,
      materialLight: campLightTheme,
      materialDark: campDarkTheme,
    });

    expect(light.colors.primary).toBe(campLightTheme.colors.primary);
  });

  it('converts numeric argb tokens with partial alpha to rgba strings', () => {
    const argbPrimary = ((0x80 << 24) | 0xff0000) as unknown as ColorValue;
    const customLight: ExpoNavigationTheme = {
      ...navigationLight,
      colors: { ...navigationLight.colors, primary: argbPrimary },
    };

    const { light } = adaptExpoRouterNavigationTheme({
      reactNavigationLight: customLight,
      reactNavigationDark: navigationDark,
      materialLight: campLightTheme,
      materialDark: campDarkTheme,
    });

    expect(light.colors.primary).toBe(campLightTheme.colors.primary);
  });
});
