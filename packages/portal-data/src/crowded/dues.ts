import { dbAdmin } from "@playa-os/db/client";
import { duesCollections, organizations, payments, profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { logError, logInfo } from "@playa-os/portal-infra/errors/logger";
import { and, eq, isNotNull } from "drizzle-orm";

import { getCrowdedClient } from "./client";

interface CreateDuesCollectionInput {
  title: string;
  campYear: number;
}

export async function createDuesCollection({ title, campYear }: CreateDuesCollectionInput) {
  const { orgId } = await requireOrgContext();
  const client = getCrowdedClient();

  const orgs = await dbAdmin.select().from(organizations).where(eq(organizations.id, orgId));
  const org = orgs[0];
  if (!org) throw new Error("Org not found");

  if (org.financialProvider !== "crowded" || !org.crowdedChapterId || org.crowdedStatus !== "active") {
    throw new Error("Crowded banking not active for this org");
  }

  const [collection] = await dbAdmin
    .insert(duesCollections)
    .values({ orgId, title, campYear, status: "draft" })
    .returning({ id: duesCollections.id });

  if (!collection) throw new Error("Failed to insert dues collection");

  let crowdedCollectionId: string | null = null;
  try {
    const crowdedColl = await client.createCollection(org.crowdedChapterId, {
      title,
      mode: "donation",
    });
    crowdedCollectionId = crowdedColl.id;

    await dbAdmin
      .update(duesCollections)
      .set({ crowdedCollectionId, status: "active" })
      .where(eq(duesCollections.id, collection.id));

    logInfo("Dues collection created in Crowded", {
      action: "crowded.dues.create_collection",
      extra: { orgId, collectionId: collection.id, crowdedCollectionId },
    });
  } catch (err) {
    logError(err, {
      action: "crowded.dues.create_collection.crowded_failed",
      extra: { orgId, collectionId: collection.id },
    });
  }

  return { collectionId: collection.id, crowdedCollectionId };
}

interface CreateIntentsOptions {
  orgId: string;
  collectionId: string;
  /** Pre-calculated net amount per member in cents. Key = profileId */
  amountsByProfileId: Record<string, number>;
  successUrl: string;
  failureUrl: string;
}

export async function createIntentsForCollection({
  orgId,
  collectionId,
  amountsByProfileId,
  successUrl,
  failureUrl,
}: CreateIntentsOptions) {
  const client = getCrowdedClient();

  const [org, collection] = await Promise.all([
    dbAdmin
      .select()
      .from(organizations)
      .where(eq(organizations.id, orgId))
      .then((r) => r[0]),
    dbAdmin
      .select()
      .from(duesCollections)
      .where(and(eq(duesCollections.id, collectionId), eq(duesCollections.orgId, orgId)))
      .then((r) => r[0]),
  ]);

  if (!org?.crowdedChapterId || !collection?.crowdedCollectionId) {
    throw new Error("Org or collection not configured for Crowded");
  }

  const profileIds = Object.keys(amountsByProfileId);

  const members = await dbAdmin
    .select({ id: profiles.id, crowdedContactId: profiles.crowdedContactId })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), isNotNull(profiles.crowdedContactId)));

  const eligible = members.filter((m) => profileIds.includes(m.id) && m.crowdedContactId);

  for (const member of eligible) {
    const requestedAmount = amountsByProfileId[member.id];
    if (!requestedAmount || !member.crowdedContactId) continue;

    try {
      const intent = await client.createIntent(org.crowdedChapterId, collection.crowdedCollectionId, {
        contactId: member.crowdedContactId,
        requestedAmount,
        successUrl,
        failureUrl,
      });

      await dbAdmin.insert(payments).values({
        orgId,
        userId: member.id,
        amount: String(requestedAmount / 100),
        paymentStatus: "pending",
        crowdedIntentId: intent.id,
        paymentUrl: intent.paymentUrl,
        duesCollectionId: collectionId,
      });

      logInfo("Created Crowded intent for member", {
        action: "crowded.dues.create_intent",
        extra: { orgId, profileId: member.id, intentId: intent.id },
      });
    } catch (err) {
      logError(err, {
        action: "crowded.dues.create_intent.failed",
        extra: { orgId, profileId: member.id },
      });
    }
  }
}
