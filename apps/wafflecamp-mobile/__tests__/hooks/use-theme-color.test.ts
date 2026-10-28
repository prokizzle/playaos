import { renderHook } from '@testing-library/react';
import { useThemeColor } from '../../hooks/use-theme-color';
import { useColorScheme } from '../../hooks/use-color-scheme';
import { Colors } from '../../constants/theme';
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../hooks/use-color-scheme', () => ({
  useColorScheme: vi.fn()
}));

describe('useThemeColor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('uses light theme color by default when colorScheme is null', () => {
    vi.mocked(useColorScheme).mockReturnValue(null as any);
    const { result } = renderHook(() => useThemeColor({}, 'text'));
    expect(result.current).toBe(Colors.light.text);
  });

  it('uses light theme color when colorScheme is light', () => {
    vi.mocked(useColorScheme).mockReturnValue('light');
    const { result } = renderHook(() => useThemeColor({}, 'background'));
    expect(result.current).toBe(Colors.light.background);
  });

  it('uses dark theme color when colorScheme is dark', () => {
    vi.mocked(useColorScheme).mockReturnValue('dark');
    const { result } = renderHook(() => useThemeColor({}, 'tint'));
    expect(result.current).toBe(Colors.dark.tint);
  });

  it('uses provided light color from props when colorScheme is light', () => {
    vi.mocked(useColorScheme).mockReturnValue('light');
    const { result } = renderHook(() => useThemeColor({ light: '#123456', dark: '#654321' }, 'text'));
    expect(result.current).toBe('#123456');
  });

  it('uses provided dark color from props when colorScheme is dark', () => {
    vi.mocked(useColorScheme).mockReturnValue('dark');
    const { result } = renderHook(() => useThemeColor({ light: '#123456', dark: '#654321' }, 'text'));
    expect(result.current).toBe('#654321');
  });
});
