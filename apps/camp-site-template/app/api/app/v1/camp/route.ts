import { json } from "@/lib/app-api";
import { fallbackProfile, getCampProfile } from "@/lib/camp";
import { readSiteConfig } from "@/lib/config";

export const dynamic = "force-dynamic";

/** Camp branding for the mobile app. Falls back to this site's configured branding. */
export async function GET(): Promise<Response> {
  const profile = await getCampProfile();
  const site = readSiteConfig();
  return json({
    camp: profile.status === "ok" ? profile.data : fallbackProfile(),
    accent: site.accent,
    source: profile.status === "ok" ? "playaos" : "site-config",
  });
}
