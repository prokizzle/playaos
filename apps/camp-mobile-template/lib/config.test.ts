import { describe, expect, it } from 'vitest';

import { DEFAULT_ACCENT, DEFAULT_AUTH_URL, DEFAULT_CAMP_NAME, readAppConfig } from './config';

const valid = {
  EXPO_PUBLIC_CAMP_NAME: 'Example Camp',
  EXPO_PUBLIC_CAMP_ACCENT: '#123abc',
  EXPO_PUBLIC_APP_SCHEME: 'examplecamp',
  EXPO_PUBLIC_CAMP_SITE_URL: 'https://camp.example.org/',
  EXPO_PUBLIC_PLAYAOS_AUTH_URL: 'https://auth.example.org',
  EXPO_PUBLIC_PLAYAOS_CLIENT_ID: 'client-123',
};

describe('readAppConfig', () => {
  it('accepts a complete environment and derives the redirect URI', () => {
    expect(readAppConfig(valid)).toEqual({
      ok: true,
      config: {
        campName: 'Example Camp',
        accent: '#123abc',
        scheme: 'examplecamp',
        siteUrl: 'https://camp.example.org',
        authUrl: 'https://auth.example.org',
        clientId: 'client-123',
        redirectUri: 'examplecamp://auth/callback',
      },
    });
  });

  it('fills branding, scheme and auth URL defaults when they are blank', () => {
    const result = readAppConfig({
      EXPO_PUBLIC_CAMP_NAME: '  ',
      EXPO_PUBLIC_CAMP_SITE_URL: 'https://camp.example.org',
      EXPO_PUBLIC_PLAYAOS_CLIENT_ID: 'client-123',
    });
    expect(result).toMatchObject({
      ok: true,
      config: {
        campName: DEFAULT_CAMP_NAME,
        accent: DEFAULT_ACCENT,
        scheme: 'examplecamp',
        authUrl: DEFAULT_AUTH_URL,
      },
    });
  });

  it('allows plain http only for local development hosts', () => {
    for (const host of ['localhost:3400', '127.0.0.1:3400', '10.0.2.2:3400']) {
      expect(readAppConfig({ ...valid, EXPO_PUBLIC_CAMP_SITE_URL: `http://${host}` }).ok).toBe(
        true,
      );
    }
    expect(
      readAppConfig({ ...valid, EXPO_PUBLIC_CAMP_SITE_URL: 'http://camp.example.org' }).ok,
    ).toBe(false);
  });

  it('rejects origins with a path, query or credentials', () => {
    for (const url of [
      'https://camp.example.org/app',
      'https://camp.example.org/?x=1',
      'https://user:pass@camp.example.org',
      'not a url',
    ]) {
      expect(readAppConfig({ ...valid, EXPO_PUBLIC_CAMP_SITE_URL: url }).ok).toBe(false);
    }
  });

  it('reports every problem and keeps valid branding when required values are missing', () => {
    const result = readAppConfig({
      EXPO_PUBLIC_CAMP_NAME: 'Example Camp',
      EXPO_PUBLIC_CAMP_ACCENT: '#00ff00',
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.campName).toBe('Example Camp');
    expect(result.accent).toBe('#00ff00');
    expect(result.problems.join(' ')).toMatch(/EXPO_PUBLIC_CAMP_SITE_URL/);
    expect(result.problems.join(' ')).toMatch(/EXPO_PUBLIC_PLAYAOS_CLIENT_ID/);
  });

  it('falls back to the default accent and name when they are invalid', () => {
    const result = readAppConfig({
      EXPO_PUBLIC_CAMP_ACCENT: 'orange',
      EXPO_PUBLIC_APP_SCHEME: 'Bad Scheme',
    });
    expect(result).toMatchObject({
      ok: false,
      campName: DEFAULT_CAMP_NAME,
      accent: DEFAULT_ACCENT,
    });
  });
});
