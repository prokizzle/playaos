function normalizeHostname(host: string): string {
  return host.toLowerCase().split(":")[0] ?? "";
}

export function isMarketingHost(host: string): boolean {
  const hostname = normalizeHostname(host);
  const baseDomain = normalizeHostname(process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app");
  return hostname === baseDomain || hostname === `www.${baseDomain}`;
}
