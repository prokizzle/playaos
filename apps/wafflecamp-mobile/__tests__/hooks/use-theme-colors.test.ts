import { renderHook } from '@testing-library/react';
import { useTheme } from 'react-native-paper';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useThemeColors } from '../../hooks/use-theme-colors';

vi.mock('react-native-paper', () => ({
  useTheme: vi.fn(),
}));

const baseColors = {
  background: '#bg',
  surfaceVariant: '#surface-variant',
  onSurface: '#on-surface',
  onSurfaceVariant: '#on-surface-variant',
  outline: '#outline',
  outlineVariant: '#outline-variant',
  surface: '#surface',
};

describe('useThemeColors', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('maps react-native-paper theme colors correctly in light mode', () => {
    vi.mocked(useTheme).mockReturnValue({ dark: false, colors: baseColors } as any);

    const { result } = renderHook(() => useThemeColors());

    expect(result.current).toEqual({
      background: '#bg',
      backgroundElevated: '#surface-variant',
      text: '#on-surface',
      textSecondary: '#on-surface-variant',
      textTertiary: '#outline',
      border: '#outline-variant',
      borderLight: '#surface-variant',
      card: '#surface',
      warning: '#b45309',
      info: '#2563eb',
    });
  });

  it('flips warning and info in dark mode', () => {
    vi.mocked(useTheme).mockReturnValue({ dark: true, colors: baseColors } as any);

    const { result } = renderHook(() => useThemeColors());

    expect(result.current.warning).toBe('#fcd34d');
    expect(result.current.info).toBe('#93c5fd');
  });
});
