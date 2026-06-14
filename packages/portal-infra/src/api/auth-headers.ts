export interface HeaderReader {
  get(name: string): string | null;
}

export function getRequestedOrgId(headers: HeaderReader): string | null {
  const forwardedOrgId = headers.get("x-playaos-org-id")?.trim();
  if (forwardedOrgId) return forwardedOrgId;

  const mobileOrgId = headers.get("x-org-id")?.trim();
  if (mobileOrgId) return mobileOrgId;

  return null;
}

export function getApiKeyBearer(headers: HeaderReader): string | null {
  const authHeader = headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) return null;
  return authHeader.slice(7);
}
