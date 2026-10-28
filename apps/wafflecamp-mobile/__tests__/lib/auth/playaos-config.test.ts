import { afterEach, describe, expect, it, vi } from 'vitest';
import { getPlayaosAuthConfig } from '@/lib/auth/playaos-config';
afterEach(() => vi.unstubAllEnvs());
describe('native OAuth configuration', () => {
  it('requires a public client registration and an explicit member API host', () => {
    vi.stubEnv('EXPO_PUBLIC_PLAYAOS_CLIENT_ID', '');
    expect(getPlayaosAuthConfig).toThrow('EXPO_PUBLIC_PLAYAOS_CLIENT_ID');
    vi.stubEnv('EXPO_PUBLIC_PLAYAOS_CLIENT_ID', 'mobile-public-client');
    vi.stubEnv('EXPO_PUBLIC_PLAYAOS_MEMBER_API_URL', 'https://members.wafflecamp.test/');
    expect(getPlayaosAuthConfig()).toEqual({
      authUrl: 'https://auth.playaos.app', apiUrl: 'https://members.wafflecamp.test',
      clientId: 'mobile-public-client', redirectUri: 'wafflecamp://auth/playaos/callback',
    });
  });
  it.each(['http://members.test', 'https://user:secret@members.test',
    'https://members.test/path', 'https://members.test?override=1', 'https://members.test#fragment'])
    ('rejects unsafe API origin %s', origin => {
      vi.stubEnv('EXPO_PUBLIC_PLAYAOS_CLIENT_ID', 'public-client');
      vi.stubEnv('EXPO_PUBLIC_PLAYAOS_MEMBER_API_URL', origin);
      expect(getPlayaosAuthConfig).toThrow('HTTPS origin');
    });
});
