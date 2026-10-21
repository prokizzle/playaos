import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { organizations } from "@playa-os/db/schema/organizations";
import { eq } from "drizzle-orm";

import { receivingConfigSchema } from "./receiving/config";

/**
 * Reply-To address that routes an applicant's reply back to their application thread.
 *
 * `RESEND_INBOUND_DOMAIN` is platform infrastructure (one inbound MX for every camp), not tenant
 * identity, so it is read directly rather than through the env-derived camp branding helper;
 * per-camp identity comes from `getOrgBranding(orgId)`. Returns null when inbound routing is not
 * configured, so callers never emit a malformed `reply-<id>@` address.
 */
export function applicationReplyAddress(applicationId: string): string | null {
  const domain = process.env.RESEND_INBOUND_DOMAIN?.trim();
  return domain ? `reply-${applicationId}@${domain}` : null;
}

/** Explicit camp receiving configuration supersedes the legacy process-wide domain. */
export async function getOrgApplicationReplyAddress(
  orgId: string,
  applicationId: string,
  database: Pick<typeof dbAdmin, "query"> | Tx = dbAdmin,
): Promise<string | null> {
  const org = await database.query.organizations.findFirst({
    where: eq(organizations.id, orgId),
    columns: { settings: true },
  });
  const settings = org?.settings as Record<string, unknown> | null;
  if (settings && Object.hasOwn(settings, "emailReceiving")) {
    const parsed = receivingConfigSchema.safeParse(settings.emailReceiving);
    if (!parsed.success) throw new Error("Invalid camp email receiving configuration");
    if (!parsed.data.enabled) throw new Error("Applicant replies are not enabled for this camp");
    return `reply-${applicationId}@${parsed.data.inboundDomain}`;
  }
  return applicationReplyAddress(applicationId);
}
