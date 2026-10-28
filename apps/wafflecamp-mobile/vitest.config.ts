import path from 'node:path';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  esbuild: {
    jsx: 'automatic',
  },
  test: {
    globals: true,
    environment: 'jsdom',
    exclude: [...configDefaults.exclude, '**/e2e/**', '**/.worktrees/**'],
    setupFiles: ['./vitest.setup.ts'],
    coverage: {
      provider: 'v8',
      include: [
        'lib/**',
        'stores/**',
        'hooks/**',
        'types/**',
        'components/ui/**',
        'components/error-boundary.tsx',
      ],
      exclude: [
        '**/*.d.ts',
        '**/icon-symbol*.tsx',
        'components/ui/editable-avatar.tsx',
        '**/index.ts',
        'hooks/use-color-scheme.ts',
        'hooks/use-color-scheme.web.ts',
        'hooks/use-theme-color.ts',
        'lib/supabase.ts',
        'lib/query-client.ts',
        'lib/sentry.ts',
        'lib/sentry.web.ts',
        'lib/notifications.web.ts',
        'lib/rnui-theme.ts',
        'lib/urls.ts',
        'types/member.ts',
        'types/directory.ts',
        'types/shifts.ts',
        'types/payments.ts',
        'types/gates.ts',
        'types/database.ts',
        'types/notifications.ts',
        'types/supabase.ts',
        /* Interface-only / re-export barrels — no executable statements to cover */
        'types/bike.ts',
        'types/packing.ts',
        'types/sign-document.ts',
        'lib/theme.ts',
        /* Utility constants/hook wrappers not exercised in test runtime */
        'lib/spacing.ts',
        'lib/paper-fonts.ts',
        'hooks/use-app-fonts.ts',
        'lib/mapbox.ts', // Aliased to __mocks__/mapbox.ts via resolve.alias
        'lib/theme/typography.ts', // Pure configureFonts() call, no logic to cover
      ],
      thresholds: {
        lines: 95,
        statements: 93,
        branches: 90,
        functions: 90,
      },
    },
  },
  resolve: {
    alias: {
      // More-specific `@/...` aliases must come before the catch-all `@`
      // alias so they win the first-match lookup.
      '@/lib/mapbox': path.resolve(__dirname, './__mocks__/mapbox.ts'),
      '@': path.resolve(__dirname, '.'),
      'react-native': 'react-native-web',
      '@sentry/react-native': path.resolve(__dirname, '__mocks__/@sentry/react-native.ts'),
      'expo-image': path.resolve(__dirname, '__mocks__/expo-image.tsx'),
      'expo-linear-gradient': path.resolve(__dirname, '__mocks__/expo-linear-gradient.tsx'),
      'expo-splash-screen': path.resolve(__dirname, '__mocks__/expo-splash-screen.ts'),
      'react-native-webview': path.resolve(__dirname, '__mocks__/react-native-webview.tsx'),
      'expo-crypto': path.resolve(__dirname, '__mocks__/expo-crypto.ts'),
      'expo-image-picker': path.resolve(__dirname, '__mocks__/expo-image-picker.ts'),
      'expo-secure-store': path.resolve(__dirname, '__mocks__/expo-secure-store.ts'),
      'react-native-ui-lib': path.resolve(__dirname, '__mocks__/react-native-ui-lib.tsx'),
      'expo-calendar': path.resolve(__dirname, '__mocks__/expo-calendar.ts'),
      'expo-notifications': path.resolve(__dirname, '__mocks__/expo-notifications.ts'),
      'expo-device': path.resolve(__dirname, '__mocks__/expo-device.ts'),
      'react-native-paper': path.resolve(__dirname, '__mocks__/react-native-paper.ts'),
      'react-native-reanimated': path.resolve(__dirname, '__mocks__/react-native-reanimated.ts'),
      'react-native-svg': path.resolve(__dirname, '__mocks__/react-native-svg.tsx'),
      'expo-updates': path.resolve(__dirname, '__mocks__/expo-updates.ts'),
      'react-native-calendars': path.resolve(__dirname, '__mocks__/react-native-calendars.ts'),
      '@react-native-community/netinfo': path.resolve(
        __dirname,
        '__mocks__/@react-native-community/netinfo.ts',
      ),
      '@react-native-community/datetimepicker': path.resolve(
        __dirname,
        '__mocks__/@react-native-community/datetimepicker.tsx',
      ),
    },
  },
});
