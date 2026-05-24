import { getAppUrl } from "@/lib/app-url";

function getDefaultAppUrl(): string {
  const baseDomain = (process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app")
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "");
  return `https://app.${baseDomain}`;
}

/** App origin for marketing CTAs and block URL resolution. */
export function getMarketingAppUrl(): string {
  const fromEnv = getAppUrl();
  if (fromEnv) {
    return fromEnv.replace(/\/+$/, "");
  }
  return getDefaultAppUrl();
}
