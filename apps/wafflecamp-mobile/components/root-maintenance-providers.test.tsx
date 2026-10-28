import { useQueryClient } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ restore: vi.fn(), splash: vi.fn(), auth: vi.fn() }));
vi.mock('@/lib/query-client', async () => {
  const { QueryClient } = await import('@tanstack/react-query');
  return {
    queryClient: new QueryClient(),
    queryPersister: { restoreClient: mocks.restore, persistClient: vi.fn(), removeClient: vi.fn() },
  };
});
vi.mock('react-native-paper', () => ({
  // Paper's Portal.Host renders portal content beside its children; the query context
  // must already exist at this boundary, rather than only around camp routes.
  PaperProvider: ({ children }: { children: ReactNode }) => {
    useQueryClient();
    return <div>{children}</div>;
  },
  Portal: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Snackbar: () => null,
}));
vi.mock('expo-router/react-navigation', () => ({
  DarkTheme: {},
  DefaultTheme: {},
  ThemeProvider: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }));
vi.mock('expo-splash-screen', () => ({ preventAutoHideAsync: vi.fn(), hideAsync: vi.fn() }));
vi.mock('@/components/animated-splash', () => ({ AnimatedSplash: mocks.splash }));
vi.mock('@/components/auth-gate', () => ({ AuthGate: mocks.auth }));
vi.mock('@/components/offline-sync-gate', () => ({
  OfflineSyncGate: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/components/mobile-maintenance-gate', () => ({
  MobileMaintenanceGate: ({ enabled, children }: { enabled: boolean; children: ReactNode }) =>
    enabled ? <div>Maintenance</div> : <div>{children}</div>,
}));
vi.mock('@/components/update-screen', () => ({ UpdateScreen: () => null }));
vi.mock('@/hooks/use-app-fonts', () => ({ useAppFonts: () => true }));
vi.mock('@/hooks/use-ota-update', () => ({
  useOtaUpdate: () => ({ updateReady: false, reloadApp: vi.fn() }),
}));
vi.mock('@/lib/notifications', () => ({
  clearBadgeCount: vi.fn(),
  registerNotificationHandlers: vi.fn(),
}));
vi.mock('@/lib/retired-burn-cache', () => ({ clearRetiredBurnCache: vi.fn() }));
vi.mock('@/lib/sentry', () => ({
  initSentry: vi.fn(),
  Sentry: { wrap: (component: unknown) => component },
}));
vi.mock('@/lib/theme/colors', () => ({ campDarkTheme: {}, campLightTheme: {} }));
vi.mock('@/lib/theme/typography', () => ({ campFonts: {} }));
vi.mock('@/lib/theme/navigation-theme', () => ({
  adaptExpoRouterNavigationTheme: () => ({ light: {}, dark: {} }),
}));
vi.mock('@/stores/auth-store', () => ({ useAuthStore: () => ({ isLoading: true }) }));
vi.mock('@/stores/toast-store', () => ({
  useToastStore: () => ({ visible: false, message: '', preset: 'info', dismiss: vi.fn() }),
}));

import RootLayout from '@/app/_layout';

describe('root maintenance provider boundaries', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.restore.mockResolvedValue(undefined);
    mocks.splash.mockImplementation(() => null);
    mocks.auth.mockImplementation(() => <div>Camp routes</div>);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('keeps the query client available to the Paper portal host in normal mode', async () => {
    vi.stubEnv('EXPO_PUBLIC_MOBILE_MAINTENANCE_MODE', 'false');
    render(<RootLayout />);
    expect(screen.getByText('Camp routes')).toBeTruthy();
    await waitFor(() => expect(mocks.restore).toHaveBeenCalled());
  });

  it('skips restoration and camp routing while allowing the maintenance splash to finish', () => {
    vi.stubEnv('EXPO_PUBLIC_MOBILE_MAINTENANCE_MODE', 'true');
    render(<RootLayout />);
    expect(screen.getByText('Maintenance')).toBeTruthy();
    expect(mocks.auth).not.toHaveBeenCalled();
    expect(mocks.restore).not.toHaveBeenCalled();
    expect(mocks.splash.mock.calls.at(-1)?.[0]).toMatchObject({ isReady: true });
  });
});
