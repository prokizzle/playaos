import { renderHook } from '@testing-library/react';
import { useNavigationTheme } from '../../hooks/use-navigation-theme';
import { useThemeColors } from '../../hooks/use-theme-colors';
import { Platform } from 'react-native';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { brandColors } from '@/lib/colors';

vi.mock('../../hooks/use-theme-colors', () => ({
  useThemeColors: vi.fn()
}));

vi.mock('react-native', () => ({
  Platform: {
    OS: 'ios',
    select: vi.fn(obj => obj.ios)
  }
}));

describe('useNavigationTheme', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns correctly formed navigation theme objects on iOS', () => {
    Platform.OS = 'ios';
    vi.mocked(useThemeColors).mockReturnValue({
      background: '#bg',
      text: '#text',
      textTertiary: '#textTertiary',
      borderLight: '#borderLight',
    } as any);

    const { result } = renderHook(() => useNavigationTheme());

    expect(result.current.colors).toBeDefined();
    
    expect(result.current.stackScreenOptions).toEqual({
      headerStyle: { backgroundColor: '#bg' },
      headerTintColor: '#text',
      headerShadowVisible: false,
      headerBackTitleVisible: false,
      headerBlurEffect: 'systemMaterial',
      headerTransparent: true,
      contentStyle: { backgroundColor: '#bg' },
    });

    expect(result.current.tabScreenOptions).toEqual({
      headerStyle: { backgroundColor: '#bg' },
      headerTintColor: '#text',
      headerShadowVisible: false,
      tabBarActiveTintColor: brandColors.wafflePrimary,
      tabBarInactiveTintColor: '#textTertiary',
      tabBarStyle: {
        backgroundColor: '#bg',
        borderTopColor: '#borderLight',
      },
    });
  });

  it('returns correctly formed navigation theme objects on Android', () => {
    Platform.OS = 'android';
    vi.mocked(useThemeColors).mockReturnValue({
      background: '#bg2',
      text: '#text2',
      textTertiary: '#textTertiary2',
      borderLight: '#borderLight2',
    } as any);

    const { result } = renderHook(() => useNavigationTheme());
    
    expect(result.current.stackScreenOptions).toEqual({
      headerStyle: { backgroundColor: '#bg2' },
      headerTintColor: '#text2',
      headerShadowVisible: false,
      headerBackTitleVisible: false,
      contentStyle: { backgroundColor: '#bg2' },
    });
  });
});
