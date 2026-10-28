/**
 * Typography — Fraunces (display/headlines) + Inter (everything else).
 *
 * Static `.ttf` cuts live in `assets/fonts/`. Each weight is registered
 * as a separate `fontFamily` because RN's `fontWeight` mapping onto
 * custom fonts is unreliable across iOS and Android.
 */
import { MD3DarkTheme, MD3LightTheme, type MD3Theme } from 'react-native-paper';

type MD3Type = MD3Theme['fonts']['default'];

export const fontAssets = {
  'Fraunces-Regular': require('../assets/fonts/Fraunces-Regular.ttf'),
  'Fraunces-SemiBold': require('../assets/fonts/Fraunces-SemiBold.ttf'),
  'Fraunces-Bold': require('../assets/fonts/Fraunces-Bold.ttf'),
  'Inter-Regular': require('../assets/fonts/Inter-Regular.ttf'),
  'Inter-Medium': require('../assets/fonts/Inter-Medium.ttf'),
  'Inter-SemiBold': require('../assets/fonts/Inter-SemiBold.ttf'),
  'Inter-Bold': require('../assets/fonts/Inter-Bold.ttf'),
} as const;

/**
 * Family name constants. Reach for these in ad-hoc StyleSheet rules
 * outside Paper's MD3 variants (e.g. custom marketing text, splash).
 */
export const fontFamily = {
  display: {
    regular: 'Fraunces-Regular',
    semibold: 'Fraunces-SemiBold',
    bold: 'Fraunces-Bold',
  },
  body: {
    regular: 'Inter-Regular',
    medium: 'Inter-Medium',
    semibold: 'Inter-SemiBold',
    bold: 'Inter-Bold',
  },
} as const;

const displayHero: Pick<MD3Type, 'fontFamily' | 'fontWeight'> = {
  fontFamily: fontFamily.display.semibold,
  fontWeight: '600',
};

const headlineQuiet: Pick<MD3Type, 'fontFamily' | 'fontWeight'> = {
  fontFamily: fontFamily.display.regular,
  fontWeight: '400',
};

const titleEmphasis: Pick<MD3Type, 'fontFamily' | 'fontWeight'> = {
  fontFamily: fontFamily.body.medium,
  fontWeight: '500',
};

const bodyDefault: Pick<MD3Type, 'fontFamily' | 'fontWeight'> = {
  fontFamily: fontFamily.body.regular,
  fontWeight: '400',
};

const labelDefault: Pick<MD3Type, 'fontFamily' | 'fontWeight'> = {
  fontFamily: fontFamily.body.medium,
  fontWeight: '500',
};

function buildFontConfig(base: MD3Theme['fonts']): MD3Theme['fonts'] {
  return {
    displayLarge: { ...base.displayLarge, ...displayHero },
    displayMedium: { ...base.displayMedium, ...displayHero },
    displaySmall: { ...base.displaySmall, ...displayHero },
    headlineLarge: { ...base.headlineLarge, ...displayHero },
    headlineMedium: { ...base.headlineMedium, ...headlineQuiet },
    headlineSmall: { ...base.headlineSmall, ...headlineQuiet },
    titleLarge: { ...base.titleLarge, ...titleEmphasis },
    titleMedium: { ...base.titleMedium, ...titleEmphasis },
    titleSmall: { ...base.titleSmall, ...titleEmphasis },
    bodyLarge: { ...base.bodyLarge, ...bodyDefault },
    bodyMedium: { ...base.bodyMedium, ...bodyDefault },
    bodySmall: { ...base.bodySmall, ...bodyDefault },
    labelLarge: { ...base.labelLarge, ...labelDefault },
    labelMedium: { ...base.labelMedium, ...labelDefault },
    labelSmall: { ...base.labelSmall, ...labelDefault },
    default: { ...base.default, ...bodyDefault },
  };
}

export const lightTheme: MD3Theme = {
  ...MD3LightTheme,
  fonts: buildFontConfig(MD3LightTheme.fonts),
};

export const darkTheme: MD3Theme = {
  ...MD3DarkTheme,
  fonts: buildFontConfig(MD3DarkTheme.fonts),
};
