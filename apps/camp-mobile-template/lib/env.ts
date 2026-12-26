// Expo inlines an EXPO_PUBLIC_* value only where the code spells out its full name after
// `process.env`, so each value is read by name here and nowhere else.
import { type PublicEnv, readAppConfig } from './config';

const env: PublicEnv = {
  EXPO_PUBLIC_CAMP_NAME: process.env.EXPO_PUBLIC_CAMP_NAME,
  EXPO_PUBLIC_CAMP_ACCENT: process.env.EXPO_PUBLIC_CAMP_ACCENT,
  EXPO_PUBLIC_APP_SCHEME: process.env.EXPO_PUBLIC_APP_SCHEME,
  EXPO_PUBLIC_CAMP_SITE_URL: process.env.EXPO_PUBLIC_CAMP_SITE_URL,
  EXPO_PUBLIC_PLAYAOS_AUTH_URL: process.env.EXPO_PUBLIC_PLAYAOS_AUTH_URL,
  EXPO_PUBLIC_PLAYAOS_CLIENT_ID: process.env.EXPO_PUBLIC_PLAYAOS_CLIENT_ID,
};

export const appConfig = readAppConfig(env);
