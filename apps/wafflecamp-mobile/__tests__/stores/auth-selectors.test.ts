import { describe, expect, it } from 'vitest';
import { selectSessionUserId, selectSessionUserIdOrEmpty } from '@/stores/auth-selectors';

describe('auth selectors', () => {
  it('selectSessionUserId returns id when present', () => {
    expect(selectSessionUserId({ session: { user: { id: 'user-1' } } })).toBe('user-1');
  });

  it('selectSessionUserId returns undefined when session is missing', () => {
    expect(selectSessionUserId({ session: null })).toBeUndefined();
  });

  it('selectSessionUserId returns undefined when user is missing', () => {
    expect(selectSessionUserId({ session: { user: null } })).toBeUndefined();
  });

  it('selectSessionUserIdOrEmpty returns id when present', () => {
    expect(selectSessionUserIdOrEmpty({ session: { user: { id: 'user-1' } } })).toBe('user-1');
  });

  it('selectSessionUserIdOrEmpty returns empty string when id is missing', () => {
    expect(selectSessionUserIdOrEmpty({ session: null })).toBe('');
  });
});
