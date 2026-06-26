interface HeaderStore {
  get(name: string): string | null;
}

function isLocalPortalHost(host: string): boolean {
  return host.startsWith("localhost") || host.startsWith("127.0.0.1") || host.includes(".local");
}

export function getPortalRequestOrigin(headers: HeaderStore): string | null {
  const rawHost = headers.get("host")?.trim() ?? "";
  const isLocal = isLocalPortalHost(rawHost);
  const orgHost = headers.get("x-org-host")?.trim() ?? "";
  const host = isLocal ? rawHost : orgHost || rawHost;
  if (!host) return null;

  const forwardedProto = headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const protocol = forwardedProto || (isLocal && rawHost.includes(":") ? "http" : "https");
  return `${protocol}://${host}`;
}

export function buildPortalRequestUrl(headers: HeaderStore, path: string): string | null {
  const origin = getPortalRequestOrigin(headers);
  if (!origin) return null;

  try {
    return new URL(path, origin).toString();
  } catch {
    return null;
  }
}
