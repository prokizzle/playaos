import { describe, expect, it } from 'vitest';
import { campLightTheme, campDarkTheme } from '@/lib/theme/colors';

describe('camp theme colors', () => {
  it('exposes new surface tokens in light theme', () => {
    expect(campLightTheme.colors.surfaceWarm).toBe('#fffbeb');
    expect(campLightTheme.colors.dangerContainer).toBe('#fee2e2');
    expect(campLightTheme.colors.successContainer).toBe('#dcfce7');
  });
  it('exposes new surface tokens in dark theme', () => {
    expect(campDarkTheme.colors.surfaceWarm).toBe('#1c1917');
    expect(campDarkTheme.colors.dangerContainer).toBe('#7f1d1d');
    expect(campDarkTheme.colors.successContainer).toBe('#14532d');
  });
  it('exposes border and divider tokens in light theme', () => {
    expect(campLightTheme.colors.borderSubtle).toBe('#0b0b0b1f');
    expect(campLightTheme.colors.divider).toBe('#0b0b0b0f');
    expect(campLightTheme.colors.successText).toBe('#22c55e');
  });
  it('exposes border and divider tokens in dark theme', () => {
    expect(campDarkTheme.colors.divider).toBe('#ffffff10');
    expect(campDarkTheme.colors.successText).toBe('#4ade80');
  });
  it('overrides MD3 primary with waffle amber in light', () => {
    expect(campLightTheme.colors.primary).toBe('#b45309');
  });
  it('overrides MD3 primary with lighter amber in dark', () => {
    expect(campDarkTheme.colors.primary).toBe('#fcd34d');
  });
});
