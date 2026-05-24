import { logError } from "@playa-os/portal-infra/errors/logger";
import { eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { organizations, orgConfigs } from "@/lib/drizzle/schema/schema";

import { createHash } from "node:crypto";

interface ClerkOrgPublicMetadata {
  plan_tier?: string;
  feature_flags?: Record<string, boolean>;
  [key: string]: unknown;
}

interface ClerkOrganizationUpdatedEvent {
  type: "organization.updated";
  data: {
    id: string;
    public_metadata: ClerkOrgPublicMetadata;
  };
}

// Sort keys before stringifying so semantically identical metadata always
// produces the same hash regardless of key insertion order.
function metadataHash(metadata: ClerkOrgPublicMetadata): string {
  const sorted = Object.fromEntries(
    Object.keys(metadata)
      .sort((a, b) => a.localeCompare(b))
      .map((k) => [k, metadata[k]]),
  );
  return createHash("sha256").update(JSON.stringify(sorted)).digest("hex");
}

export async function processClerkOrganizationUpdated(event: ClerkOrganizationUpdatedEvent): Promise<void> {
  const { id: clerkOrgId, public_metadata } = event.data;

  const org = await db.query.organizations.findFirst({
    where: eq(organizations.clerkOrgId, clerkOrgId),
    columns: { id: true },
  });

  if (!org) {
    logError(`Clerk webhook: org not found for clerkOrgId ${clerkOrgId}`, { action: "webhook:clerk.orgUpdated" });
    return;
  }

  const hash = metadataHash(public_metadata);

  const [existing] = await db
    .select({ clerkMetadataHash: orgConfigs.clerkMetadataHash })
    .from(orgConfigs)
    .where(eq(orgConfigs.orgId, org.id))
    .limit(1);

  if (existing?.clerkMetadataHash === hash) {
    return;
  }

  await db
    .insert(orgConfigs)
    .values({
      orgId: org.id,
      planTier: public_metadata.plan_tier ?? null,
      featureFlags: public_metadata.feature_flags ?? {},
      clerkMetadataHash: hash,
      syncedAt: new Date().toISOString(),
    })
    .onConflictDoUpdate({
      target: orgConfigs.orgId,
      set: {
        planTier: public_metadata.plan_tier ?? null,
        featureFlags: public_metadata.feature_flags ?? {},
        clerkMetadataHash: hash,
        syncedAt: new Date().toISOString(),
      },
    });
}

export async function processClerkEvent(type: string, data: unknown): Promise<void> {
  if (type === "organization.updated") {
    await processClerkOrganizationUpdated(data as ClerkOrganizationUpdatedEvent);
  }
}
