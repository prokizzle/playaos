import { describe, it, expect } from 'vitest';
import { hrefKey } from '@/lib/href-key';

describe('hrefKey', () => {
  it('returns string routes as-is', () => {
    expect(hrefKey('/(member)/home' as never)).toBe('/(member)/home');
  });

  it('returns pathname only when no params', () => {
    expect(hrefKey({ pathname: '/(member)/home' } as never)).toBe('/(member)/home');
  });

  it('serializes params stably (keys sorted)', () => {
    expect(
      hrefKey({ pathname: '/screen', params: { b: '2', a: '1' } } as never),
    ).toBe('/screen?{"a":"1","b":"2"}');
  });

  it('falls back to stableSerialize for non-pathname objects', () => {
    const result = hrefKey({ foo: 'bar' } as never);
    expect(result).toBe('{"foo":"bar"}');
  });

  it('falls back when pathname is empty string', () => {
    const result = hrefKey({ pathname: '' } as never);
    expect(typeof result).toBe('string');
  });

  it('stableSerialize handles null', () => {
    expect(hrefKey(null as never)).toBe('null');
  });

  it('stableSerialize handles undefined', () => {
    expect(hrefKey(undefined as never)).toBe('undefined');
  });

  it('stableSerialize handles number', () => {
    expect(hrefKey(42 as never)).toBe('42');
  });

  it('stableSerialize handles boolean', () => {
    expect(hrefKey(true as never)).toBe('true');
  });

  it('stableSerialize handles array', () => {
    expect(hrefKey(['a', 'b'] as never)).toBe('["a","b"]');
  });

  it('stableSerialize handles nested array in params', () => {
    expect(
      hrefKey({ pathname: '/screen', params: { ids: ['1', '2'] } } as never),
    ).toBe('/screen?{"ids":["1","2"]}');
  });
});
