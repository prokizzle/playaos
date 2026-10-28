import { configureFonts } from 'react-native-paper';
import { lightTheme } from '@/lib/paper-fonts';

// Start from the project's existing Fraunces/Inter mapping (preserves all 16 variants)
// then layer our two adjustments on top.
const baseFonts = lightTheme.fonts;
const fontConfig = {
  headlineSmall: { ...baseFonts.headlineSmall, letterSpacing: -0.4 },
  headlineMedium: { ...baseFonts.headlineMedium, letterSpacing: -0.4 },
  bodyMedium: { ...baseFonts.bodyMedium, lineHeight: 22 },
};

export const campFonts = configureFonts({ config: { ...baseFonts, ...fontConfig }, isV3: true });
