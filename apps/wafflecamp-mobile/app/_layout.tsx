import { QueryClientProvider } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import {
  DarkTheme as NavigationDarkTheme,
  DefaultTheme as NavigationDefaultTheme,
  ThemeProvider,
} from 'expo-router/react-navigation';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useState } from 'react';
import { AppState, useColorScheme } from 'react-native';
import { PaperProvider, Portal, Snackbar } from 'react-native-paper';
import 'react-native-reanimated';

import { AnimatedSplash } from '@/components/animated-splash';
import { AuthGate } from '@/components/auth-gate';
import { MobileMaintenanceGate } from '@/components/mobile-maintenance-gate';
import { OfflineSyncGate } from '@/components/offline-sync-gate';
import { UpdateScreen } from '@/components/update-screen';
import { useAppFonts } from '@/hooks/use-app-fonts';
import { useOtaUpdate } from '@/hooks/use-ota-update';
import { clearBadgeCount, registerNotificationHandlers } from '@/lib/notifications';
import { queryClient, queryPersister } from '@/lib/query-client';
import { clearRetiredBurnCache } from '@/lib/retired-burn-cache';
import { initSentry, Sentry } from '@/lib/sentry';
import { campDarkTheme, campLightTheme } from '@/lib/theme/colors';
import { adaptExpoRouterNavigationTheme } from '@/lib/theme/navigation-theme';
import { campFonts } from '@/lib/theme/typography';
import { useAuthStore } from '@/stores/auth-store';
import { useToastStore } from '@/stores/toast-store';

// Keep the native splash visible while JS loads
SplashScreen.preventAutoHideAsync();

initSentry();
if (process.env.EXPO_PUBLIC_MOBILE_MAINTENANCE_MODE !== 'true') {
  registerNotificationHandlers();
}

const campLightThemeWithFonts = { ...campLightTheme, fonts: campFonts };
const campDarkThemeWithFonts = { ...campDarkTheme, fonts: campFonts };

const { light: navLightTheme, dark: navDarkTheme } = adaptExpoRouterNavigationTheme({
  reactNavigationLight: NavigationDefaultTheme,
  reactNavigationDark: NavigationDarkTheme,
  materialLight: campLightThemeWithFonts,
  materialDark: campDarkThemeWithFonts,
});

function RootLayout() {
  const mobileMaintenance = process.env.EXPO_PUBLIC_MOBILE_MAINTENANCE_MODE === 'true';
  const { isLoading } = useAuthStore();
  const [splashDone, setSplashDone] = useState(false);
  const colorScheme = useColorScheme();
  const { updateReady, reloadApp } = useOtaUpdate();
  const [showUpdateDialog, setShowUpdateDialog] = useState(false);
  const { visible, message, preset, dismiss } = useToastStore();
  const fontsLoaded = useAppFonts();

  const isDark = colorScheme === 'dark';
  const paperTheme = isDark ? campDarkThemeWithFonts : campLightThemeWithFonts;
  const navigationTheme = useMemo(() => (isDark ? navDarkTheme : navLightTheme), [isDark]);

  useEffect(() => {
    clearRetiredBurnCache();
  }, []);

  // Show dialog when an OTA update is ready
  useEffect(() => {
    if (updateReady) setShowUpdateDialog(true);
  }, [updateReady]);

  // Hide the native splash once our animated one is mounted
  useEffect(() => {
    SplashScreen.hideAsync();
  }, []);

  // Clear all notifications and badge when app comes to foreground
  useEffect(() => {
    clearBadgeCount();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') clearBadgeCount();
    });
    return () => sub.remove();
  }, []);

  const content = (
    <PaperProvider theme={paperTheme}>
      <ThemeProvider value={navigationTheme}>
        <MobileMaintenanceGate
          enabled={mobileMaintenance}
          updateReady={updateReady}
          onUpdate={reloadApp}
        >
          <OfflineSyncGate>
            <AuthGate />
          </OfflineSyncGate>
        </MobileMaintenanceGate>
        <StatusBar style="auto" />
        {!splashDone && (
          <AnimatedSplash
            isReady={(mobileMaintenance || !isLoading) && fontsLoaded}
            onFinish={() => setSplashDone(true)}
          />
        )}
      </ThemeProvider>
      <Portal>
        <Snackbar
          visible={visible}
          onDismiss={dismiss}
          duration={4000}
          action={preset === 'error' ? { label: 'Dismiss', onPress: dismiss } : undefined}
        >
          {message}
        </Snackbar>
        {showUpdateDialog && !mobileMaintenance && (
          <UpdateScreen onUpdate={reloadApp} onDismiss={() => setShowUpdateDialog(false)} />
        )}
      </Portal>
    </PaperProvider>
  );
  return mobileMaintenance ? (
    <QueryClientProvider client={queryClient}>{content}</QueryClientProvider>
  ) : (
    <PersistQueryClientProvider client={queryClient} persistOptions={{ persister: queryPersister }}>
      {content}
    </PersistQueryClientProvider>
  );
}

export default Sentry.wrap(RootLayout);
