import type { ExpoConfig } from 'expo/config';

// Everything that names the camp comes from the environment, so a fork rebrands the app by editing
// .env rather than this file. The defaults are the fictional Example Camp, which keeps
// `expo export` and `expo install --check` working with no environment at all.
const name = process.env.EXPO_PUBLIC_CAMP_NAME?.trim() || 'Example Camp';
const scheme = process.env.EXPO_PUBLIC_APP_SCHEME?.trim() || 'examplecamp';
const bundleId = process.env.EXPO_PUBLIC_BUNDLE_ID?.trim() || 'org.example.camp';

const config: ExpoConfig = {
  name,
  slug: scheme,
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  scheme,
  userInterfaceStyle: 'automatic',
  ios: {
    supportsTablet: true,
    bundleIdentifier: bundleId,
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: bundleId,
    allowBackup: false,
    adaptiveIcon: {
      foregroundImage: './assets/splash-icon.png',
      backgroundColor: '#1F3A4D',
    },
  },
  web: {
    output: 'single',
    favicon: './assets/favicon.png',
  },
  plugins: ['expo-router', 'expo-secure-store', 'expo-web-browser'],
};

export default config;
