import { describe, expect, it } from 'vitest';

import { isUuid } from '@/lib/uuid';

describe('isUuid', () => {
  it.each([
    'f4dbb9af-361a-419b-9401-93032c4cd668',
    'F4DBB9AF-361A-419B-9401-93032C4CD668',
    '00000000-0000-0000-0000-000000000000',
  ])('accepts %s', (value) => {
    expect(isUuid(value)).toBe(true);
  });

  it.each([
    // The deep-link path segment that reached Postgres as an id (WAFFLECAMP-MOBILE-3A).
    'profile',
    'edit',
    '',
    '   ',
    'f4dbb9af361a419b940193032c4cd668',
    'f4dbb9af-361a-419b-9401-93032c4cd66',
    'f4dbb9af-361a-419b-9401-93032c4cd668-extra',
    'zzzzzzzz-361a-419b-9401-93032c4cd668',
  ])('rejects %j', (value) => {
    expect(isUuid(value)).toBe(false);
  });

  it.each([undefined, null, 42, {}, []])('rejects the non-string %j', (value) => {
    expect(isUuid(value)).toBe(false);
  });
});

describe('isUuid rejects non-canonical forms Postgres would otherwise accept', () => {
  it.each([
    '{f4dbb9af-361a-419b-9401-93032c4cd668}',
    'urn:uuid:f4dbb9af-361a-419b-9401-93032c4cd668',
  ])('rejects %j', (value) => {
    expect(isUuid(value)).toBe(false);
  });
});
