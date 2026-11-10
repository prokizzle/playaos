// @vitest-environment node

/**
 * playa-0i3qp.11.69: the unattributed payments queue, against an isolated local Postgres.
 *
 *   - list shows an open payment marker with its payment and payer, and never another org's;
 *   - the payer comes from the provider's identity, not payments.user_id (an attendee or debtor);
 *   - re-run on an unmapped Crowded collection stays unattributed; after the mapping, it attributes;
 *   - re-run refuses a closed marker, a refunded payment and a payment with no stored webhook data;
 *   - a dismiss that lands during a re-run reports dismissed, not attributed;
 *   - a refund that lands after the re-run's check credits, links and closes nothing;
 *   - a payment a void or manual refund reversed, still succeeded, is refused and credited nothing;
 *   - dismiss closes a marker once, recording the admin and the note.
 */

import { dbAdmin } from "@playa-os/db/client";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { processCrowdedPayment } from "../crowded/processors/process-payment";
import type { CrowdedPaymentEventData, CrowdedWebhookEventEnvelope } from "../crowded/types";
import { flagPaymentMarker, paymentMarkerKey } from "./attribution-markers";
import { dismissUnattributedPayment, listUnattributedPayments, rerunUnattributedPayment } from "./unattributed-queue";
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

const ids = { org: randomUUID(), otherOrg: randomUUID(), member: randomUUID(), admin: randomUUID() };
const CONTACT = `cw-contact-${ids.member}`;
const CROWDED_COLLECTION = `cw-collection-${ids.member}`;

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

function success(crowdedPaymentId: string): CrowdedWebhookEventEnvelope<CrowdedPaymentEventData> {
  return {
    eventId: `evt-${crowdedPaymentId}`,
    eventType: "collect.payment.succeeded",
    version: "1.0",
    timestamp: "2041-08-13T12:00:00.000Z",
    context: { partnerId: "partner", organizationId: "crowded-org", chapterId: "chapter" },
    data: {
      paymentId: crowdedPaymentId,
      intentId: `cw-intent-${crowdedPaymentId}`,
      collectionId: CROWDED_COLLECTION,
      contactId: CONTACT,
      amount: 25000,
      fee: 0,
      method: "card",
      status: "succeeded",
    },
  };
}

/** Record an unattributed Crowded payment; returns its marker key. */
async function unattributedPayment(): Promise<string> {
  const crowdedPaymentId = `cw-payment-${randomUUID()}`;
  await expect(processCrowdedPayment({ db: dbAdmin }, success(crowdedPaymentId), ids.org)).resolves.toMatchObject({
    unattributed: "unmapped_collection",
  });
  const [payment] = await sql()<{ id: string }[]>`
    SELECT id FROM public.payments WHERE org_id = ${ids.org} AND crowded_payment_id = ${crowdedPaymentId}`;
  if (!payment) throw new Error("payment not recorded");
  return paymentMarkerKey("crowded-attribution", payment.id);
}

/**
 * `dbAdmin`, but `race` commits on its own connection just before the processor opens its
 * transaction: after the re-run's checks, before the processor's row lock.
 */
function racing(race: () => Promise<unknown>): typeof dbAdmin {
  return new Proxy(dbAdmin, {
    get(target, prop, receiver) {
      if (prop !== "transaction") return Reflect.get(target, prop, receiver);
      return async (...args: Parameters<typeof dbAdmin.transaction>) => {
        await race();
        return target.transaction(...args);
      };
    },
  });
}

const paymentId = (markerKey: string) => markerKey.split(":")[1] ?? "";

async function mapCollection() {
  await sql()`INSERT INTO public.dues_collections (org_id, title, camp_year, crowded_collection_id, status)
    VALUES (${ids.org}, 'Dues', 2041, ${CROWDED_COLLECTION}, 'active')`;
}

/** Unmap without deleting: a linked payment's FK keeps the collection. */
async function unmapCollection() {
  await sql()`UPDATE public.dues_collections SET crowded_collection_id = NULL WHERE org_id = ${ids.org}`;
}

async function marker(markerKey: string) {
  const [row] = await sql()<
    { resolution: string | null; resolved_by_profile_id: string | null; resolution_note: string | null }[]
  >`
    SELECT resolution, resolved_by_profile_id, resolution_note FROM public.transaction_reconciliation_skipped
    WHERE org_id = ${ids.org} AND marker_key = ${markerKey}`;
  return row;
}

describe.skipIf(!client)("unattributed payments queue (playa-0i3qp.11.69)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      for (const org of [ids.org, ids.otherOrg]) {
        await tx`INSERT INTO public.organizations (id, name, slug) VALUES (${org}, 'Queue', ${`queue-${org}`})`;
      }
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status, crowded_contact_id,
          first_name, last_name, email)
        VALUES (${ids.member}, ${ids.org}, ${ids.member.slice(0, 12)}, 'member', 'active', ${CONTACT},
          'Pat', 'Payer', ${`pat-${ids.member}@example.com`})`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      for (const org of [ids.org, ids.otherOrg]) {
        await tx`DELETE FROM public.transaction_reconciliation_skipped WHERE org_id = ${org}`;
        await tx`DELETE FROM public.payments WHERE org_id = ${org}`;
        await tx`DELETE FROM public.dues_collections WHERE org_id = ${org}`;
        await tx`DELETE FROM public.profiles WHERE org_id = ${org}`;
        await tx`DELETE FROM public.organizations WHERE id = ${org}`;
      }
    });
    await client.end();
  });

  it("lists an open marker with its payment and payer, and only for its own org", async () => {
    const key = await unattributedPayment();
    // Another org's marker naming the same payment id must not join to it.
    await flagPaymentMarker(dbAdmin, { orgId: ids.otherOrg, markerKey: key, reason: "unmapped_collection" });

    const rows = await listUnattributedPayments(dbAdmin, ids.org);
    expect(rows.find((row) => row.markerKey === key)).toMatchObject({
      prefix: "crowded-attribution",
      reason: "unmapped_collection",
      amount: "250.00",
      payerName: "Pat Payer",
      payerEmail: `pat-${ids.member}@example.com`,
      memberName: "Pat Payer",
    });
    expect(await listUnattributedPayments(dbAdmin, ids.otherOrg)).toEqual([]);
  });

  it("names a Givebutter ticket's donor as payer and its attendee as the member", async () => {
    const [payment] = await sql()<{ id: string }[]>`
      INSERT INTO public.payments (org_id, user_id, amount, payment_method, payment_status, payment_date,
          givebutter_transaction_id, raw_webhook_data)
      VALUES (${ids.org}, ${ids.member}, 80, 'givebutter', 'succeeded', now(), ${`gb-${randomUUID()}`},
        ${sql().json({ email: "donor@example.com", first_name: "Dana", last_name: "Donor" })})
      RETURNING id`;
    if (!payment) throw new Error("payment not inserted");
    const key = paymentMarkerKey("ticket-activation", payment.id);
    await flagPaymentMarker(dbAdmin, { orgId: ids.org, markerKey: key, reason: "no_participation" });

    expect((await listUnattributedPayments(dbAdmin, ids.org)).find((row) => row.markerKey === key)).toMatchObject({
      payerName: "Dana Donor",
      payerEmail: "donor@example.com",
      memberName: "Pat Payer",
      memberEmail: `pat-${ids.member}@example.com`,
    });
  });

  it("names a Crowded payment's payer from its contact, not the debtor it is recorded for", async () => {
    const debtor = randomUUID();
    await sql()`INSERT INTO public.profiles (id, org_id, referral_code, role, status, first_name, last_name, email)
      VALUES (${debtor}, ${ids.org}, ${debtor.slice(0, 12)}, 'member', 'active', 'Dee', 'Debtor',
        ${`dee-${debtor}@example.com`})`;
    const key = await unattributedPayment();
    await sql()`UPDATE public.payments SET user_id = ${debtor}
      WHERE org_id = ${ids.org} AND id::text = ${paymentId(key)}`;

    expect((await listUnattributedPayments(dbAdmin, ids.org)).find((row) => row.markerKey === key)).toMatchObject({
      payerName: "Pat Payer",
      payerEmail: `pat-${ids.member}@example.com`,
      memberName: "Dee Debtor",
    });

    // A contact id two profiles share names no payer rather than a guess.
    await sql()`UPDATE public.profiles SET crowded_contact_id = ${CONTACT} WHERE id = ${debtor}`;
    try {
      expect((await listUnattributedPayments(dbAdmin, ids.org)).find((row) => row.markerKey === key)).toMatchObject({
        payerName: null,
        payerEmail: null,
        memberName: "Dee Debtor",
      });
    } finally {
      await sql()`UPDATE public.profiles SET crowded_contact_id = NULL WHERE id = ${debtor}`;
    }
  });

  it("re-runs as still unattributed, then attributes once the collection is mapped", async () => {
    const key = await unattributedPayment();
    await expect(rerunUnattributedPayment(dbAdmin, ids.org, key)).resolves.toEqual({
      kind: "still_unattributed",
      reason: "unmapped_collection",
    });

    await sql()`INSERT INTO public.dues_collections (org_id, title, camp_year, crowded_collection_id, status)
      VALUES (${ids.org}, 'Dues', 2041, ${CROWDED_COLLECTION}, 'active')`;
    try {
      await expect(rerunUnattributedPayment(dbAdmin, ids.org, key)).resolves.toEqual({ kind: "attributed" });
      expect(await marker(key)).toMatchObject({ resolution: "auto_resolved" });
      const [linked] = await sql()<{ dues_collection_id: string | null }[]>`
        SELECT dues_collection_id FROM public.payments
        WHERE org_id = ${ids.org} AND id::text = ${key.split(":")[1] ?? ""}`;
      expect(linked?.dues_collection_id).not.toBeNull();
      expect((await listUnattributedPayments(dbAdmin, ids.org)).some((row) => row.markerKey === key)).toBe(false);
      await expect(rerunUnattributedPayment(dbAdmin, ids.org, key)).resolves.toEqual({
        kind: "refused",
        reason: "closed",
      });
    } finally {
      // Unmap without deleting: the re-run linked the payment, and the FK keeps the collection.
      await sql()`UPDATE public.dues_collections SET crowded_collection_id = NULL WHERE org_id = ${ids.org}`;
    }
  });

  it("refuses a refunded payment and one with no stored webhook data", async () => {
    const refunded = await unattributedPayment();
    await sql()`UPDATE public.payments SET payment_status = 'refunded', refunded_at = now()
      WHERE org_id = ${ids.org} AND id::text = ${refunded.split(":")[1] ?? ""}`;
    await expect(rerunUnattributedPayment(dbAdmin, ids.org, refunded)).resolves.toEqual({
      kind: "refused",
      reason: "refunded",
    });

    const bare = await unattributedPayment();
    await sql()`UPDATE public.payments SET raw_webhook_data = NULL
      WHERE org_id = ${ids.org} AND id::text = ${bare.split(":")[1] ?? ""}`;
    await expect(rerunUnattributedPayment(dbAdmin, ids.org, bare)).resolves.toEqual({
      kind: "refused",
      reason: "missing_webhook_data",
    });

    await expect(rerunUnattributedPayment(dbAdmin, ids.otherOrg, bare)).resolves.toEqual({
      kind: "refused",
      reason: "not_found",
    });
  });

  it("reports a dismiss that lands during the re-run as dismissed, not attributed", async () => {
    const key = await unattributedPayment();
    await mapCollection();
    try {
      const db = racing(() =>
        dismissUnattributedPayment(dbAdmin, { orgId: ids.org, markerKey: key, profileId: ids.admin, note: "Dup" }),
      );
      await expect(rerunUnattributedPayment(db, ids.org, key)).resolves.toEqual({ kind: "dismissed" });
      expect(await marker(key)).toMatchObject({ resolution: "dismissed", resolved_by_profile_id: ids.admin });
    } finally {
      await unmapCollection();
    }
  });

  it("credits, links and closes nothing when a refund lands after the re-run's check", async () => {
    const key = await unattributedPayment();
    await mapCollection();
    try {
      const db = racing(
        () => sql()`UPDATE public.payments SET payment_status = 'refunded', refunded_at = now()
          WHERE org_id = ${ids.org} AND id::text = ${paymentId(key)}`,
      );
      await expect(rerunUnattributedPayment(db, ids.org, key)).resolves.toEqual({
        kind: "refused",
        reason: "refunded",
      });
      expect(await marker(key)).toMatchObject({ resolution: null });
      const [row] = await sql()<{ dues_collection_id: string | null; payment_status: string }[]>`
        SELECT dues_collection_id, payment_status FROM public.payments
        WHERE org_id = ${ids.org} AND id::text = ${paymentId(key)}`;
      expect(row).toEqual({ dues_collection_id: null, payment_status: "refunded" });
    } finally {
      await unmapCollection();
    }
  });

  it("refuses a payment a void reversed, though the original is still succeeded", async () => {
    const key = await unattributedPayment();
    // A void appends a negative payment pointing at the original and leaves the original succeeded.
    await sql()`INSERT INTO public.payments (org_id, user_id, amount, payment_method, payment_status, payment_date,
        raw_webhook_data)
      VALUES (${ids.org}, ${ids.member}, -250, 'void', 'succeeded', now(),
        ${sql().json({ manual: true, void: true, member_id: ids.member, original_payment_id: paymentId(key) })})`;
    await mapCollection();
    try {
      await expect(rerunUnattributedPayment(dbAdmin, ids.org, key)).resolves.toEqual({
        kind: "refused",
        reason: "reversed",
      });
      expect(await marker(key)).toMatchObject({ resolution: null });
      const [row] = await sql()<{ dues_collection_id: string | null; payment_status: string }[]>`
        SELECT dues_collection_id, payment_status FROM public.payments
        WHERE org_id = ${ids.org} AND id::text = ${paymentId(key)}`;
      expect(row).toEqual({ dues_collection_id: null, payment_status: "succeeded" });
      const [credited] = await sql()<{ count: number }[]>`
        SELECT count(*)::int AS count FROM public.dues_payments
        WHERE org_id = ${ids.org} AND payment_id::text = ${paymentId(key)}`;
      expect(credited?.count).toBe(0);
    } finally {
      await unmapCollection();
    }
  });

  it("dismisses an open marker once, with the admin and the note", async () => {
    const key = await unattributedPayment();
    const input = { orgId: ids.org, markerKey: key, profileId: ids.admin, note: "Paid twice; refunded in Crowded" };

    await expect(dismissUnattributedPayment(dbAdmin, input)).resolves.toBe(true);
    expect(await marker(key)).toEqual({
      resolution: "dismissed",
      resolved_by_profile_id: ids.admin,
      resolution_note: "Paid twice; refunded in Crowded",
    });
    await expect(dismissUnattributedPayment(dbAdmin, input)).resolves.toBe(false);
    await expect(dismissUnattributedPayment(dbAdmin, { ...input, orgId: ids.otherOrg })).resolves.toBe(false);
  });
});
