import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase', () => ({
  supabaseUrl: 'https://supabase.test',
}));

import { normalizeStoragePublicUrl } from '@/lib/storage-public-url';

describe('normalizeStoragePublicUrl', () => {
  it('returns undefined for missing and whitespace-only values', () => {
    expect(normalizeStoragePublicUrl(undefined)).toBeUndefined();
    expect(normalizeStoragePublicUrl(null)).toBeUndefined();
    expect(normalizeStoragePublicUrl('   ')).toBeUndefined();
  });

  it('rewrites different-origin absolute URLs to supabase origin', () => {
    expect(normalizeStoragePublicUrl('https://img.test/storage/v1/object/public/a.jpg')).toBe(
      'https://supabase.test/storage/v1/object/public/a.jpg',
    );
  });

  it('normalizes relative URLs to absolute supabase URLs', () => {
    expect(normalizeStoragePublicUrl('/storage/v1/object/public/a.jpg')).toBe(
      'https://supabase.test/storage/v1/object/public/a.jpg',
    );
  });

  it('keeps same-origin absolute URLs', () => {
    expect(normalizeStoragePublicUrl('https://supabase.test/storage/v1/object/public/a.jpg')).toBe(
      'https://supabase.test/storage/v1/object/public/a.jpg',
    );
  });
});
