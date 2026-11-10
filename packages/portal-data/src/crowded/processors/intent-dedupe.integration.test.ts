// @vitest-environment node

/**
 * playa-0i3qp.11.68: a Crowded success completes the checkout's pending intent payment, against an
 * isolated local Postgres.
 *
 *   - one success completes the pending row in place: one payment, still on its dues collection;
 *   - the same success delivered twice at once still leaves one succeeded payment;
 *   - a success with no checkout row inserts one payment, and a concurrent replay adds none;
 *   - payments_crowded_intent_id_key refuses a second row for one intent.
 */

import { dbAdmin } from "@playa-os/db/client";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { CrowdedPaymentEventData, CrowdedWebhookEventEnvelope } from "../types";
import { INTENT_ALREADY_PAID_ERROR, processCrowdedPayment } from "./process-payment";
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

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

function success(intentId: string, paymentId: string): CrowdedWebhookEventEnvelope<CrowdedPaymentEventData> {
  return {
    eventId: `evt-${paymentId}`,
    eventType: "collect.payment.succeeded",
    version: "1.0",
    timestamp: "2041-08-13T12:00:00.000Z",
    context: { partnerId: "partner", organizationId: "crowded-org", chapterId: "chapter" },
    data: {
      paymentId,
      intentId,
      collectionId: CROWDED_COLLECTION,
      contactId: CONTACT,
      amount: 25000,
      fee: 0,
      method: "card",
      status: "succeeded",
    },
  };
}

/** createIntentsForCollection's row: pending, keyed by the intent only. */
async function checkout(intentId: string) {
  await sql()`
    INSERT INTO public.payments (org_id, user_id, amount, payment_status, crowded_intent_id, payment_url,
      dues_collection_id)
    VALUES (${ids.org}, ${ids.member}, 250, 'pending', ${intentId}, 'https://pay.example/intent',
      ${ids.collection})`;
}

function rowsFor(intentId: string) {
  return sql()<
    { id: string; payment_status: string; crowded_payment_id: string | null; dues_collection_id: string | null }[]
  >`
    SELECT id, payment_status, crowded_payment_id, dues_collection_id
    FROM public.payments WHERE org_id = ${ids.org} AND crowded_intent_id = ${intentId}`;
}

const deliver = (intentId: string, paymentId: string) =>
  processCrowdedPayment({ db: dbAdmin }, success(intentId, paymentId), ids.org);

describe.skipIf(!client)("Crowded success completes the pending intent payment (playa-0i3qp.11.68)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Crowded intent', ${`crowded-intent-${ids.org}`})`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status, crowded_contact_id)
        VALUES (${ids.member}, ${ids.org}, ${ids.member.slice(0, 12)}, 'member', 'approved', ${CONTACT})`;
      await tx`INSERT INTO public.dues_collections (id, org_id, title, camp_year, crowded_collection_id, status)
        VALUES (${ids.collection}, ${ids.org}, 'Dues', 2041, ${CROWDED_COLLECTION}, 'active')`;
    });
  });

  beforeEach(async () => {
    await sql()`DELETE FROM public.payments WHERE org_id = ${ids.org}`;
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.dues_collections WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("completes the pending row in place, keeping its dues collection", async () => {
    const intent = `cw-intent-${randomUUID()}`;
    await checkout(intent);

    await expect(deliver(intent, "cw-payment-a")).resolves.toMatchObject({ success: true });

    expect(await rowsFor(intent)).toEqual([
      expect.objectContaining({
        payment_status: "succeeded",
        crowded_payment_id: "cw-payment-a",
        dues_collection_id: ids.collection,
      }),
    ]);
  });

  it("leaves one succeeded payment when the same success arrives twice at once", async () => {
    const intent = `cw-intent-${randomUUID()}`;
    await checkout(intent);
    const paymentId = `cw-payment-${randomUUID()}`;

    const results = await Promise.all([deliver(intent, paymentId), deliver(intent, paymentId)]);

    expect(results.map((r) => r.success)).toEqual([true, true]);
    const rows = await rowsFor(intent);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ payment_status: "succeeded", crowded_payment_id: paymentId });
  });

  it("lets only one of two different payments complete one intent at once; the other is refused", async () => {
    for (let round = 0; round < 5; round++) {
      const intent = `cw-intent-${randomUUID()}`;
      await checkout(intent);
      const paymentIds = [`cw-payment-${randomUUID()}`, `cw-payment-${randomUUID()}`];

      const results = await Promise.all(paymentIds.map((paymentId) => deliver(intent, paymentId)));

      // Without the intent row lock both would read it unpaid, and the later write would silently
      // replace the first payment.
      expect(results.filter((r) => r.success)).toHaveLength(1);
      expect(results.filter((r) => r.error === INTENT_ALREADY_PAID_ERROR)).toHaveLength(1);
      const winner = paymentIds[results.findIndex((r) => r.success)];
      expect(await rowsFor(intent)).toEqual([expect.objectContaining({ crowded_payment_id: winner })]);
    }
  });

  it("inserts one payment for a success with no checkout row, even when replayed concurrently", async () => {
    const intent = `cw-intent-${randomUUID()}`;
    const paymentId = `cw-payment-${randomUUID()}`;

    const results = await Promise.all([deliver(intent, paymentId), deliver(intent, paymentId)]);

    expect(results.map((r) => r.success)).toEqual([true, true]);
    expect(await rowsFor(intent)).toHaveLength(1);
  });

  it("refuses a second row for one intent", async () => {
    const intent = `cw-intent-${randomUUID()}`;
    await checkout(intent);

    await expect(checkout(intent)).rejects.toMatchObject({ code: "23505" });
  });
});
