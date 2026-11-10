// @vitest-environment node

/**
 * #2380 review: reassigning an expired event scholarship re-creates its Givebutter code, against an
 * isolated local Postgres. The status transaction locks the discount_codes row; the provider sync
 * stores the new link through dbAdmin. Run inside that transaction, the sync's write waits on the
 * lock while the transaction waits on the sync, so the reassign never returns. The sync must run
 * after commit. And when an expiry commits while that create is in flight, the new code must not be
 * linked: it is deleted instead. Givebutter itself is mocked; everything else is the real database.
 */

import { dbAdmin } from "@playa-os/db/client";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { updateScholarshipStatus } from "./write";
import { randomUUID } from "node:crypto";

const gb = vi.hoisted(() => ({
  createDiscountCodeForOrg: vi.fn(),
  deleteDiscountCodeForOrg: vi.fn(),
  listDiscountCodesForOrg: vi.fn(),
}));
vi.mock("../givebutter/campaigns", () => gb);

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
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 3, prepare: false }) : null;

const YEAR = 2041;
const ids = {
  org: randomUUID(),
  member: randomUUID(),
  event: randomUUID(),
  tier: randomUUID(),
  code: randomUUID(),
  scholarship: randomUUID(),
};
// Long enough for a normal reassign, short enough that a hang fails instead of timing out the suite.
const HANG_MS = 8000;

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

describe.skipIf(!client)("reassigning an expired event scholarship syncs Givebutter after commit (#2380)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Reassign sync', ${`reassign-sync-${ids.org}`})`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
        VALUES (${ids.member}, ${ids.org}, ${ids.member.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, start_date)
        VALUES (${ids.event}, ${ids.org}, ${`burn-${ids.event}`}, 'Burn', ${`${YEAR}-08-25`})`;
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status)
        VALUES (${ids.org}, ${ids.event}, ${ids.member}, 'confirmed')`;
      await tx`INSERT INTO public.fee_tiers (id, org_id, name, display_name, amount, event_id, year, is_active)
        VALUES (${ids.tier}, ${ids.org}, 'base_dues', 'Base Dues', 300, ${ids.event}, ${YEAR}, true)`;
      await tx`INSERT INTO public.givebutter_tier_mappings (org_id, fee_tier_id, campaign_id)
        VALUES (${ids.org}, ${ids.tier}, 'camp-event')`;
      // Expiry deleted the Givebutter code and cleared the link.
      await tx`INSERT INTO public.discount_codes (id, org_id, code, discount_type, discount_value, is_active)
        VALUES (${ids.code}, ${ids.org}, ${`REASSIGN-${ids.code.slice(0, 8)}`}, 'fixed', 100, false)`;
      await tx`INSERT INTO public.discount_code_events (org_id, event_id, discount_code_id)
        VALUES (${ids.org}, ${ids.event}, ${ids.code})`;
      await tx`INSERT INTO public.scholarships
        (id, org_id, user_id, event_id, year, promo_code, discount_amount, status, discount_code_id)
        VALUES (${ids.scholarship}, ${ids.org}, ${ids.member}, ${ids.event}, ${YEAR},
          ${`REASSIGN-${ids.code.slice(0, 8)}`}, 100, 'expired', ${ids.code})`;
    });
    gb.createDiscountCodeForOrg.mockResolvedValue({ ok: true, value: { id: 77 } });
  });

  afterAll(async () => {
    if (!client) return;
    await client`DELETE FROM public.scholarships WHERE org_id = ${ids.org}`;
    await client`DELETE FROM public.discount_code_events WHERE org_id = ${ids.org}`;
    await client`DELETE FROM public.discount_codes WHERE org_id = ${ids.org}`;
    await client`DELETE FROM public.givebutter_tier_mappings WHERE org_id = ${ids.org}`;
    await client`DELETE FROM public.fee_tiers WHERE org_id = ${ids.org}`;
    await client`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
    await client`DELETE FROM public.events WHERE org_id = ${ids.org}`;
    await client`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
    await client`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    await client.end();
  });

  it(
    "returns, reactivates the code and stores the event campaign's new link",
    async () => {
      const hang = new Promise<"hung">((resolve) => setTimeout(() => resolve("hung"), HANG_MS));

      const result = await Promise.race([
        updateScholarshipStatus({ db: dbAdmin, orgId: ids.org, scholarshipId: ids.scholarship, status: "assigned" }),
        hang,
      ]);

      expect(result).not.toBe("hung");
      expect(result).toMatchObject({ ok: true });
      expect(gb.createDiscountCodeForOrg).toHaveBeenCalledWith(expect.objectContaining({ campaignId: "camp-event" }));
      const [code] = await sql()<
        { is_active: boolean; givebutter_discount_code_id: string | null; givebutter_campaign_id: string | null }[]
      >`SELECT is_active, givebutter_discount_code_id, givebutter_campaign_id
      FROM public.discount_codes WHERE id = ${ids.code}`;
      expect(code).toEqual({
        is_active: true,
        givebutter_discount_code_id: "77",
        givebutter_campaign_id: "camp-event",
      });
    },
    HANG_MS + 5000,
  );

  it(
    "deletes the new Givebutter code when an expiry commits while the create is in flight",
    async () => {
      // Start from an expired scholarship whose provider code is already gone.
      gb.deleteDiscountCodeForOrg.mockResolvedValue({ ok: true });
      await expect(
        updateScholarshipStatus({ db: dbAdmin, orgId: ids.org, scholarshipId: ids.scholarship, status: "expired" }),
      ).resolves.toMatchObject({ ok: true });
      gb.createDiscountCodeForOrg.mockReset();
      gb.deleteDiscountCodeForOrg.mockReset().mockResolvedValue({ ok: true });

      let releaseCreate: (value: { ok: true; value: { id: number } }) => void = () => undefined;
      gb.createDiscountCodeForOrg.mockReturnValue(
        new Promise((resolve) => {
          releaseCreate = resolve;
        }),
      );

      const reassign = updateScholarshipStatus({
        db: dbAdmin,
        orgId: ids.org,
        scholarshipId: ids.scholarship,
        status: "assigned",
      });
      await vi.waitFor(() => expect(gb.createDiscountCodeForOrg).toHaveBeenCalled(), { timeout: HANG_MS });

      // The reassign has committed and holds no lock while Givebutter is pending, so expiry completes.
      const hang = new Promise<"hung">((resolve) => setTimeout(() => resolve("hung"), HANG_MS));
      const expiry = await Promise.race([
        updateScholarshipStatus({ db: dbAdmin, orgId: ids.org, scholarshipId: ids.scholarship, status: "expired" }),
        hang,
      ]);
      expect(expiry).toMatchObject({ ok: true });
      expect(gb.deleteDiscountCodeForOrg).not.toHaveBeenCalled(); // nothing was linked yet

      releaseCreate({ ok: true, value: { id: 88 } });
      await expect(reassign).resolves.toMatchObject({ ok: true });

      expect(gb.deleteDiscountCodeForOrg).toHaveBeenCalledWith(
        expect.objectContaining({ orgId: ids.org, campaignId: "camp-event", discountCodeId: "88" }),
      );
      const [code] = await sql()<
        { is_active: boolean; givebutter_discount_code_id: string | null; givebutter_campaign_id: string | null }[]
      >`SELECT is_active, givebutter_discount_code_id, givebutter_campaign_id
      FROM public.discount_codes WHERE id = ${ids.code}`;
      expect(code).toEqual({ is_active: false, givebutter_discount_code_id: null, givebutter_campaign_id: null });
    },
    HANG_MS * 3,
  );
});
