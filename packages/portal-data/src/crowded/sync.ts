import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { logError, logInfo, logWarning } from "@playa-os/portal-infra/errors/logger";
import { and, eq, inArray, isNull } from "drizzle-orm";

import { getCrowdedClient } from "./client";
import type { CrowdedContact } from "./types";

const BATCH_SIZE = 100;

interface SyncOptions {
  orgId: string;
  chapterId: string;
  profileIds?: string[]; // if omitted, syncs all un-synced approved members
}

function toE164(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("1") && digits.length === 11) return `+${digits}`;
  if (digits.length === 10) return `+1${digits}`;
  return `+${digits}`;
}

export async function syncMembersToContacts({ orgId, chapterId, profileIds }: SyncOptions) {
  const client = getCrowdedClient();

  const conditions = [eq(profiles.orgId, orgId), isNull(profiles.crowdedContactId)];
  if (profileIds?.length) {
    conditions.push(inArray(profiles.id, profileIds));
  }

  const toSync = await dbAdmin
    .select()
    .from(profiles)
    .where(and(...conditions));

  if (toSync.length === 0) return;

  // Chunk into batches of 100
  const batches: (typeof toSync)[] = [];
  for (let i = 0; i < toSync.length; i += BATCH_SIZE) {
    batches.push(toSync.slice(i, i + BATCH_SIZE));
  }

  for (const batch of batches) {
    // Members with no address on file (ADR-060) are EXCLUDED from contact sync rather
    // than sent with an empty string — Crowded keys contacts by email, so a blank would
    // either be rejected or collapse every address-less member into one contact.
    const contacts: CrowdedContact[] = batch
      .filter((p): p is typeof p & { email: string } => Boolean(p.email))
      .map((p) => ({
        firstName: p.firstName ?? "",
        lastName: p.lastName ?? "",
        email: p.email,
        mobile: toE164(p.phone ?? ""),
        dateOfBirth: p.birthday ?? "",
        idempotencyKey: p.id,
      }));
    if (contacts.length === 0) continue;

    try {
      const result = await client.bulkCreateContacts(chapterId, { contacts });

      for (const created of result.contacts) {
        if (!created.idempotencyKey) continue;
        await dbAdmin
          .update(profiles)
          .set({ crowdedContactId: created.id, crowdedSyncPending: false })
          .where(and(eq(profiles.id, created.idempotencyKey), eq(profiles.orgId, orgId)));
      }

      logInfo(`Synced ${result.contacts.length} contacts to Crowded`, {
        action: "crowded.sync",
        extra: { orgId, chapterId, count: result.contacts.length },
      });
    } catch (err) {
      logError(err, { action: "crowded.sync.batch", extra: { orgId, chapterId, batchSize: batch.length } });

      const ids = batch.map((p) => p.id);
      await dbAdmin
        .update(profiles)
        .set({ crowdedSyncPending: true })
        .where(and(inArray(profiles.id, ids), eq(profiles.orgId, orgId)));

      logWarning(`Flagged ${ids.length} profiles as crowded_sync_pending`, {
        action: "crowded.sync.batch.failed",
        extra: { orgId },
      });
    }
  }
}
