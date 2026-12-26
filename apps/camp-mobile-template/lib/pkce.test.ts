import { describe, expect, it } from 'vitest';

import { authorizeUrl, createPkcePair, readCallback, toBase64Url, toHex } from './pkce';

const fakeCrypto = {
  randomBytes: async (length: number) => new Uint8Array(length).fill(171),
  sha256Base64: async (input: string) => `${input.length}+/abc==`,
};

describe('pkce', () => {
  it('converts base64 to unpadded base64url', () => {
    expect(toBase64Url('a+b/c==')).toBe('a-b_c');
  });

  it('hex-encodes bytes', () => {
    expect(toHex(new Uint8Array([0, 15, 255]))).toBe('000fff');
  });

  it('creates a 64-character verifier and an S256 challenge of it', async () => {
    const pair = await createPkcePair(fakeCrypto);
    expect(pair.verifier).toHaveLength(64);
    expect(pair.state).toHaveLength(64);
    expect(pair.challenge).toBe('64-_abc');
  });

  it('builds the authorize URL with PKCE parameters', async () => {
    const pkce = await createPkcePair(fakeCrypto);
    const url = new URL(
      authorizeUrl({
        authUrl: 'https://auth.example.org',
        clientId: 'client-1',
        redirectUri: 'examplecamp://auth/callback',
        pkce,
      }),
    );
    expect(url.origin + url.pathname).toBe('https://auth.example.org/oauth/authorize');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'client-1',
      redirect_uri: 'examplecamp://auth/callback',
      response_type: 'code',
      scope: 'openid profile email',
      state: pkce.state,
      code_challenge: pkce.challenge,
      code_challenge_method: 'S256',
    });
  });
});

describe('readCallback', () => {
  const redirect = 'examplecamp://auth/callback';

  it('returns the code when state matches', () => {
    expect(readCallback(`${redirect}?code=abc&state=s1`, redirect, 's1')).toBe('abc');
  });

  it.each([
    ['a different state', `${redirect}?code=abc&state=other`],
    ['a repeated state', `${redirect}?code=abc&state=s1&state=s1`],
    ['an error', `${redirect}?error=access_denied&state=s1`],
    ['no code', `${redirect}?state=s1`],
    ['two codes', `${redirect}?code=a&code=b&state=s1`],
    ['another path', 'examplecamp://other?code=abc&state=s1'],
    ['another scheme', 'evil://auth/callback?code=abc&state=s1'],
    ['garbage', 'not a url'],
  ])('rejects a callback with %s', (_label, url) => {
    expect(readCallback(url, redirect, 's1')).toBeNull();
  });
});
