import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useStyles } from '@/hooks/use-styles';
import type { ThemeColors } from '@/hooks/use-theme-colors';
import { useThemeColors } from '@/hooks/use-theme-colors';

vi.mock('@/hooks/use-theme-colors', () => ({
  useThemeColors: vi.fn(),
}));

const lightColors: ThemeColors = {
  background: '#fff',
  backgroundElevated: '#f0f0f0',
  text: '#111',
  textSecondary: '#222',
  textTertiary: '#333',
  border: '#444',
  borderLight: '#555',
  card: '#666',
  warning: '#777',
  info: '#888',
};

const darkColors: ThemeColors = {
  background: '#000',
  backgroundElevated: '#111',
  text: '#eee',
  textSecondary: '#ddd',
  textTertiary: '#ccc',
  border: '#bbb',
  borderLight: '#aaa',
  card: '#999',
  warning: '#888',
  info: '#777',
};

describe('useStyles', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('does not recreate styles when color values stay the same', () => {
    const factory = vi.fn((colors: ThemeColors) => ({ textColor: colors.text }));
    const stableLightColors = { ...lightColors };

    vi.mocked(useThemeColors).mockReturnValue(stableLightColors);
    const { rerender } = renderHook(() => useStyles(factory));

    vi.mocked(useThemeColors).mockReturnValue(stableLightColors);
    rerender();

    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('recreates styles when theme colors change', () => {
    const factory = vi.fn((colors: ThemeColors) => ({ textColor: colors.text }));

    vi.mocked(useThemeColors).mockReturnValue(lightColors);
    const { rerender } = renderHook(() => useStyles(factory));

    vi.mocked(useThemeColors).mockReturnValue(darkColors);
    rerender();

    expect(factory).toHaveBeenCalledTimes(2);
  });
});
