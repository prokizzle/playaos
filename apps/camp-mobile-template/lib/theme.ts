import { appConfig } from './env';

/** Branding for the screens: the configured camp, or Example Camp while the app is unconfigured. */
export const brand = appConfig.ok
  ? { campName: appConfig.config.campName, accent: appConfig.config.accent }
  : { campName: appConfig.campName, accent: appConfig.accent };
