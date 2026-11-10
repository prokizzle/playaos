// @vitest-environment node

/**
 * playa-0i3qp.11.69: payment attribution markers open, close and reopen, against an isolated local
 * Postgres.
 *
 *   - a Crowded success on an unmapped collection opens crowded-attribution:<paymentId>;
 *   - once the collection is mapped, a redelivery closes it as auto_resolved;
 *   - a later unattributed delivery reopens an auto_resolved marker;
 *   - a dismissed marker stays closed for the reason it was dismissed for, and reopens for another;
 *   - the resolution check refuses a resolution without resolved_at;
 *   - the check is validated (20261110220000, playa-0i3qp.11.88), not left NOT VALID.
 */

import { dbAdmin } from "@playa-os/db/client";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { processCrowdedPayment } from "../crowded/processors/process-payment";
import type { CrowdedPaymentEventData, CrowdedWebhookEventEnvelope } from "../crowded/types";
import { flagPaymentMarker, paymentMarkerKey } from "./attribution-markers";
import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_QUERY_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_QUERY_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;

const ids = { org: randomUUID(), member: randomUUID(), collection: randomUUID() };
const CONTACT = `cw-contact-${ids.member}`;
const CROWDED_COLLECTION = `cw-collection-${ids.collection}`;
const CROWDED_PAYMENT = `cw-payment-${ids.member}`;

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

const success: CrowdedWebhookEventEnvelope<CrowdedPaymentEventData> = {
  eventId: `evt-${CROWDED_PAYMENT}`,
  eventType: "collect.payment.succeeded",
  version: "1.0",
  timestamp: "2041-08-13T12:00:00.000Z",
  context: { partnerId: "partner", organizationId: "crowded-org", chapterId: "chapter" },
  data: {
    paymentId: CROWDED_PAYMENT,
    intentId: `cw-intent-${ids.member}`,
    collectionId: CROWDED_COLLECTION,
    contactId: CONTACT,
    amount: 25000,
    fee: 0,
    method: "card",
    status: "succeeded",
  },
};

const deliver = () => processCrowdedPayment({ db: dbAdmin }, success, ids.org);

async function marker(markerKey: string) {
  const [row] = await sql()<{ reason: string; resolution: string | null; resolved_at: string | null }[]>`
    SELECT reason, resolution, resolved_at FROM public.transaction_reconciliation_skipped
    WHERE org_id = ${ids.org} AND marker_key = ${markerKey}`;
  return row;
}

describe.skipIf(!client)("payment attribution markers (playa-0i3qp.11.69)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Attribution markers', ${`attribution-markers-${ids.org}`})`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status, crowded_contact_id)
        VALUES (${ids.member}, ${ids.org}, ${ids.member.slice(0, 12)}, 'member', 'active', ${CONTACT})`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.transaction_reconciliation_skipped WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.dues_collections WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("opens on an unmapped collection, closes once it is mapped, and reopens when it is not", async () => {
    await expect(deliver()).resolves.toMatchObject({ success: true, unattributed: "unmapped_collection" });
    const [payment] = await sql()<{ id: string }[]>`
      SELECT id FROM public.payments WHERE org_id = ${ids.org} AND crowded_payment_id = ${CROWDED_PAYMENT}`;
    if (!payment) throw new Error("payment not recorded");
    const key = paymentMarkerKey("crowded-attribution", payment.id);
    expect(await marker(key)).toMatchObject({ reason: "unmapped_collection", resolution: null, resolved_at: null });

    await sql()`INSERT INTO public.dues_collections (id, org_id, title, camp_year, crowded_collection_id, status)
      VALUES (${ids.collection}, ${ids.org}, 'Dues', 2041, ${CROWDED_COLLECTION}, 'active')`;
    await expect(deliver()).resolves.toEqual({ success: true, userId: ids.member });
    const closed = await marker(key);
    expect(closed?.resolution).toBe("auto_resolved");
    expect(closed?.resolved_at).not.toBeNull();
    // The marker closes only on a linked payment: this one had no checkout row, so the replay links it.
    const [linked] = await sql()<{ dues_collection_id: string | null }[]>`
      SELECT dues_collection_id FROM public.payments WHERE id = ${payment.id}`;
    expect(linked?.dues_collection_id).toBe(ids.collection);

    // Unmap without deleting: the linked payment now references the collection.
    await sql()`UPDATE public.dues_collections SET crowded_collection_id = NULL WHERE org_id = ${ids.org}`;
    await expect(deliver()).resolves.toMatchObject({ unattributed: "unmapped_collection" });
    expect(await marker(key)).toMatchObject({ resolution: null, resolved_at: null });
  });

  it("keeps a dismissed marker closed for its reason and reopens it for another", async () => {
    const key = paymentMarkerKey("event-attribution", randomUUID());
    await flagPaymentMarker(dbAdmin, { orgId: ids.org, markerKey: key, reason: "campaign_unmapped" });
    await sql()`UPDATE public.transaction_reconciliation_skipped
      SET resolved_at = now(), resolution = 'dismissed', resolved_reason = reason
      WHERE org_id = ${ids.org} AND marker_key = ${key}`;

    await flagPaymentMarker(dbAdmin, { orgId: ids.org, markerKey: key, reason: "campaign_unmapped" });
    expect(await marker(key)).toMatchObject({ resolution: "dismissed" });

    await flagPaymentMarker(dbAdmin, { orgId: ids.org, markerKey: key, reason: "campaign_ambiguous" });
    expect(await marker(key)).toMatchObject({ reason: "campaign_ambiguous", resolution: null, resolved_at: null });
  });

  it("refuses a resolution without resolved_at", async () => {
    const key = paymentMarkerKey("ticket-activation", randomUUID());
    await flagPaymentMarker(dbAdmin, { orgId: ids.org, markerKey: key, reason: "no_participation" });

    await expect(
      sql()`UPDATE public.transaction_reconciliation_skipped SET resolution = 'dismissed'
        WHERE org_id = ${ids.org} AND marker_key = ${key}`,
    ).rejects.toThrow(/transaction_reconciliation_skipped_resolution_check/);
  });

  it("holds the resolution check as validated, not NOT VALID (playa-0i3qp.11.88)", async () => {
    const [constraint] = await sql()<{ convalidated: boolean }[]>`
      SELECT convalidated FROM pg_constraint
      WHERE conrelid = 'public.transaction_reconciliation_skipped'::regclass
        AND conname = 'transaction_reconciliation_skipped_resolution_check'`;
    expect(constraint?.convalidated).toBe(true);
  });

  it("refuses resolved_at without a resolution", async () => {
    // `resolution IN (...)` is NULL for a NULL resolution, and a CHECK passes NULL, so the closed
    // branch needs its own `resolution IS NOT NULL`.
    const key = paymentMarkerKey("ticket-activation", randomUUID());
    await flagPaymentMarker(dbAdmin, { orgId: ids.org, markerKey: key, reason: "no_participation" });

    await expect(
      sql()`UPDATE public.transaction_reconciliation_skipped SET resolved_at = now()
        WHERE org_id = ${ids.org} AND marker_key = ${key}`,
    ).rejects.toThrow(/transaction_reconciliation_skipped_resolution_check/);
  });
});
