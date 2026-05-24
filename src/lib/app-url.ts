/**
 * Resolve the public app URL for links in emails, redirects, etc.
 * Requires NEXT_PUBLIC_APP_URL in production; in preview uses VERCEL_URL when set.
 */

import { getCampBranding } from "@playa-os/portal-data/config/camp";

export function getAppUrl(): string {
  const camp = getCampBranding();
  if (camp.appUrl) return camp.appUrl;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "";
}
