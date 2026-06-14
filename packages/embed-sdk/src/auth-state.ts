let token: string | null = null;
let profileId: string | null = null;

export function getAuthState(): { token: string | null; profileId: string | null } {
  return { token, profileId };
}

export function getToken(): string | null {
  return token;
}

export function setToken(nextToken: string, nextProfileId: string | null): void {
  token = nextToken;
  profileId = nextProfileId;
}

export function clearAuth(): void {
  token = null;
  profileId = null;
}
