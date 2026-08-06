import { dbAdmin } from "@playa-os/db/client";
import { organizations } from "@playa-os/db/schema";
import { eq } from "drizzle-orm";

import { getCampBranding } from "./camp";

/**
 * Per-org branding, read from the row rather than the environment (PLA-1048).
 *
 * `getCampBranding()` is a single-camp leftover from the waffles-admin port: it reads
 * `NEXT_PUBLIC_CAMP_NAME` and falls back to the literal `"Camp"`. `apps/portal` is ONE
 * deployment serving every `{slug}.playaos.app`, with the org resolved per request from the
 * host — so a process-level env var is necessarily one value for every tenant.
 *
 * That variable is unset in production, so every email currently renders `"Camp"` in its
 * header, footer and subject line while `organizations.name` holds the real name. With one
 * org that is merely wrong; with two it is cross-tenant.
 *
 * Use this anywhere an org's identity is shown to that org's members. `getCampBranding()`
 * remains correct only for values that are genuinely global — `emailFrom` and `emailFromName`
 * are already hardcoded to `info@playaos.app` / `PlayaOS`, and the app URLs are infrastructure.
 */
export interface OrgBranding {
  /** Display name, e.g. "BRC Pickleball Club". Never the `"Camp"` placeholder. */
  name: string;
  /** Reply-to / support address for this org, or null when unset. */
  contactEmail: string | null;
}

/**
 * Resolve branding for one org.
 *
 * Falls back to the env-derived name only when the row is missing entirely — a deleted or
 * bogus orgId — so a normal lookup never silently reverts to `"Camp"`. `organizations.name`
 * is NOT NULL, so a found row always yields a real name.
 */
export async function getOrgBranding(orgId: string): Promise<OrgBranding> {
  const org = await dbAdmin.query.organizations.findFirst({
    columns: { name: true, contactEmail: true },
    where: eq(organizations.id, orgId),
  });

  if (!org) return { name: getCampBranding().name, contactEmail: null };
  return { name: org.name, contactEmail: org.contactEmail ?? null };
}

/**
 * The org's display name, or the env fallback when `orgId` is absent.
 *
 * For call sites that are org-scoped in principle but do not yet thread an orgId — previews,
 * and any path still being migrated. Prefer {@link getOrgBranding} and pass the real id.
 */
export async function getOrgName(orgId: string | undefined): Promise<string> {
  if (!orgId) return getCampBranding().name;
  return (await getOrgBranding(orgId)).name;
}
