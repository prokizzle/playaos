import { describe, it, expect } from 'vitest';
import {
  resolveWidgetId,
  getDuesTierKey,
  DEFAULT_WIDGET_ID,
  type WidgetConfig,
} from '@/lib/givebutter-widgets';

function makeWidget(overrides: Partial<WidgetConfig> = {}): WidgetConfig {
  return {
    id: '1',
    category: 'dues',
    tier_key: 'standard',
    widget_id: 'exact-match',
    label: null,
    is_active: true,
    year: 2025,
    ...overrides,
  };
}

describe('resolveWidgetId', () => {
  it('returns exact match when category and tierKey match an active widget', () => {
    const widgets = [makeWidget({ tier_key: 'supporter', widget_id: 'w-supporter' })];
    expect(resolveWidgetId(widgets, 'dues', 'supporter')).toBe('w-supporter');
  });

  it('skips inactive widgets and falls through', () => {
    const widgets = [
      makeWidget({ tier_key: 'supporter', widget_id: 'w-inactive', is_active: false }),
      makeWidget({ tier_key: 'default', widget_id: 'w-fallback' }),
    ];
    expect(resolveWidgetId(widgets, 'dues', 'supporter')).toBe('w-fallback');
  });

  it('returns category-default fallback when exact match is missing', () => {
    const widgets = [makeWidget({ tier_key: 'default', widget_id: 'w-default' })];
    expect(resolveWidgetId(widgets, 'dues', 'patron')).toBe('w-default');
  });

  it('returns DEFAULT_WIDGET_ID when no active widgets match at all', () => {
    const widgets = [
      makeWidget({ tier_key: 'base', widget_id: 'w-base', is_active: false }),
    ];
    expect(resolveWidgetId(widgets, 'dues', 'patron')).toBe(DEFAULT_WIDGET_ID);
  });

  it('returns DEFAULT_WIDGET_ID for empty widget list', () => {
    expect(resolveWidgetId([], 'dues', 'standard')).toBe(DEFAULT_WIDGET_ID);
  });

  it('does not double-search when tierKey is already the fallback key', () => {
    // When tierKey === 'default' for dues, exact search IS the fallback search
    const widgets = [makeWidget({ tier_key: 'default', widget_id: 'w-default' })];
    expect(resolveWidgetId(widgets, 'dues', 'default')).toBe('w-default');
  });

  it('uses correct fallback keys per category', () => {
    // rv_addon fallback key is 'all'
    const widgets = [makeWidget({ category: 'rv_addon', tier_key: 'all', widget_id: 'w-rv-all' })];
    expect(resolveWidgetId(widgets, 'rv_addon', 'large')).toBe('w-rv-all');

    // donation fallback key is 'default'
    const donationWidgets = [
      makeWidget({ category: 'donation', tier_key: 'default', widget_id: 'w-don-default' }),
    ];
    expect(resolveWidgetId(donationWidgets, 'donation', 'one-time')).toBe('w-don-default');
  });

  it('matches on category — does not cross-match different categories', () => {
    const widgets = [makeWidget({ category: 'donation', tier_key: 'standard', widget_id: 'w-don' })];
    expect(resolveWidgetId(widgets, 'dues', 'standard')).toBe(DEFAULT_WIDGET_ID);
  });
});

describe('getDuesTierKey', () => {
  it('returns the tier key for valid tiers', () => {
    expect(getDuesTierKey('base')).toBe('base');
    expect(getDuesTierKey('standard')).toBe('standard');
    expect(getDuesTierKey('supporter')).toBe('supporter');
    expect(getDuesTierKey('patron')).toBe('patron');
    expect(getDuesTierKey('default')).toBe('default');
  });

  it('returns "default" for null', () => {
    expect(getDuesTierKey(null)).toBe('default');
  });

  it('returns "default" for unrecognized strings', () => {
    expect(getDuesTierKey('gold')).toBe('default');
    expect(getDuesTierKey('')).toBe('default');
    expect(getDuesTierKey('STANDARD')).toBe('default');
  });
});
