import { describe, expect, it } from 'vitest';
import { TEN_PRINCIPLES, TEN_PRINCIPLES_SOURCE_URL } from '@/lib/content/ten-principles';

describe('TEN_PRINCIPLES', () => {
  it('exports exactly 10 principles', () => {
    expect(TEN_PRINCIPLES).toHaveLength(10);
  });
  it('each principle has non-empty title and body', () => {
    for (const p of TEN_PRINCIPLES) {
      expect(p.title.length).toBeGreaterThan(0);
      expect(p.body.length).toBeGreaterThan(20);
    }
  });
  it('first principle is Radical Inclusion', () => {
    expect(TEN_PRINCIPLES[0].title).toBe('Radical Inclusion');
  });
  it('last principle is Immediacy', () => {
    expect(TEN_PRINCIPLES[9].title).toBe('Immediacy');
  });
  it('exposes canonical source URL', () => {
    expect(TEN_PRINCIPLES_SOURCE_URL).toBe('https://burningman.org/about/10-principles/');
  });
});
