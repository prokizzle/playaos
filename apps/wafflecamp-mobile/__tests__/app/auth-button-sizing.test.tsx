import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn(), captureException: vi.fn() } }));

interface CapturedButtonProps {
  children?: ReactNode;
  contentStyle?: Record<string, unknown>;
  labelStyle?: Record<string, unknown>;
  maxFontSizeMultiplier?: number;
}

const { capturedButtons } = vi.hoisted(() => ({
  capturedButtons: [] as CapturedButtonProps[],
}));

vi.mock('expo-router', () => ({
  router: { push: vi.fn() },
}));

vi.mock('expo-apple-authentication', () => ({
  AppleAuthenticationButton: () => <div />,
  AppleAuthenticationButtonType: { SIGN_IN: 'SIGN_IN' },
  AppleAuthenticationButtonStyle: { BLACK: 'BLACK', WHITE: 'WHITE' },
  AppleAuthenticationScope: { FULL_NAME: 'FULL_NAME', EMAIL: 'EMAIL' },
  signInAsync: vi.fn(),
}));

vi.mock('expo-device', () => ({ isDevice: false }));

vi.mock('expo-image', () => ({
  Image: () => <img alt="" />,
}));

vi.mock('@expo/vector-icons', () => ({
  FontAwesome: () => <span />,
}));

vi.mock('react-native-paper', () => ({
  Button: (props: CapturedButtonProps) => {
    capturedButtons.push(props);
    return <button type="button">{props.children}</button>;
  },
  Divider: () => <hr />,
  Text: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
  TextInput: () => <input />,
  useTheme: () => ({
    colors: {
      background: '#fff',
      onSurface: '#111',
      onSurfaceVariant: '#666',
      primary: '#f2a626',
    },
    dark: false,
  }),
}));

vi.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));

vi.mock('@/lib/auth/google', () => ({ signInWithGoogle: vi.fn() }));
vi.mock('@/lib/browser', () => ({ openUrl: vi.fn() }));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      signInWithOtp: vi.fn(),
      signInWithPassword: vi.fn(),
      signInWithIdToken: vi.fn(),
    },
  },
}));
vi.mock('@/stores/toast-store', () => ({
  useToastStore: (selector: (state: { showToast: () => void }) => unknown) =>
    selector({ showToast: vi.fn() }),
}));

describe('auth button sizing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedButtons.length = 0;
  });

  it('lets sign-in Paper buttons grow instead of clipping labels to a fixed content height', async () => {
    const { default: SignInScreen } = await import('@/app/(auth)/sign-in');

    render(<SignInScreen />);

    const sizedButtons = capturedButtons.filter((button) => button.contentStyle);

    expect(sizedButtons).toHaveLength(2);
    for (const button of sizedButtons) {
      expect(button.contentStyle).toMatchObject({ minHeight: 52 });
      expect(button.contentStyle).not.toHaveProperty('height');
    }
  });

  it('caps welcome CTA label scaling so signed-out buttons do not truncate', async () => {
    const { default: WelcomeScreen } = await import('@/app/(auth)/welcome');

    render(<WelcomeScreen />);

    const ctaButtons = capturedButtons.filter((button) =>
      ['Apply to Camp', 'Sign In'].includes(String(button.children)),
    );

    expect(ctaButtons).toHaveLength(2);
    for (const button of ctaButtons) {
      expect(button.contentStyle).toMatchObject({ minHeight: 52 });
      expect(button.maxFontSizeMultiplier).toBe(1.25);
      expect(button.labelStyle).toMatchObject({ marginHorizontal: 8 });
      expect(button.contentStyle).not.toHaveProperty('height');
    }
  });
});
