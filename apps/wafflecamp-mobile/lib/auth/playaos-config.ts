export interface PlayaosAuthConfig {
  authUrl: string;
  apiUrl: string;
  clientId: string;
  redirectUri: string;
}

function httpsOrigin(raw: string, name: string): string {
  const url = new URL(raw);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/'
  ) {
    throw new Error(`${name} must be an HTTPS origin`);
  }
  return url.origin;
}

/** Public client only: no organization API key or client secret belongs in an app bundle. */
export function getPlayaosAuthConfig(): PlayaosAuthConfig {
  const clientId = process.env.EXPO_PUBLIC_PLAYAOS_CLIENT_ID?.trim();
  if (!clientId) throw new Error('EXPO_PUBLIC_PLAYAOS_CLIENT_ID is required');
  return {
    authUrl: httpsOrigin(
      process.env.EXPO_PUBLIC_PLAYAOS_AUTH_URL ?? 'https://auth.playaos.app',
      'EXPO_PUBLIC_PLAYAOS_AUTH_URL',
    ),
    apiUrl: httpsOrigin(
      process.env.EXPO_PUBLIC_PLAYAOS_MEMBER_API_URL ?? '',
      'EXPO_PUBLIC_PLAYAOS_MEMBER_API_URL',
    ),
    clientId,
    // Stable native callback, independent of Expo Go/dev-server host. Register this exact URI.
    redirectUri: 'wafflecamp://auth/playaos/callback',
  };
}
