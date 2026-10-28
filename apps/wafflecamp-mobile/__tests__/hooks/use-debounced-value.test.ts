import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useDebouncedValue } from '@/hooks/use-debounced-value';

describe('useDebouncedValue', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns the initial value immediately', () => {
    const { result } = renderHook(() => useDebouncedValue('a', 250));
    expect(result.current).toBe('a');
  });

  it('updates only after the delay elapses', () => {
    const { result, rerender } = renderHook(({ v }) => useDebouncedValue(v, 250), {
      initialProps: { v: 'a' },
    });

    rerender({ v: 'ab' });
    expect(result.current).toBe('a'); // not yet

    act(() => {
      vi.advanceTimersByTime(249);
    });
    expect(result.current).toBe('a'); // still pending

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe('ab'); // debounce fired
  });

  it('stores function values without invoking them', () => {
    const fn = () => 'result';
    const { result } = renderHook(({ v }) => useDebouncedValue(v, 250), {
      initialProps: { v: fn },
    });
    // React would call a bare function passed to useState; the value must survive intact.
    expect(result.current).toBe(fn);
  });

  it('coalesces rapid changes into a single update (only the last value lands)', () => {
    const { result, rerender } = renderHook(({ v }) => useDebouncedValue(v, 250), {
      initialProps: { v: '' },
    });

    rerender({ v: 'y' });
    act(() => vi.advanceTimersByTime(100));
    rerender({ v: 'yo' });
    act(() => vi.advanceTimersByTime(100));
    rerender({ v: 'yoga' });
    // Timer keeps resetting; value hasn't settled yet.
    expect(result.current).toBe('');

    act(() => vi.advanceTimersByTime(250));
    expect(result.current).toBe('yoga');
  });
});
