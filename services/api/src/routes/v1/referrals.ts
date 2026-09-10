import { OpenAPIHono } from "@hono/zod-openapi";
import { createReferral, getReferralById, listReferrals } from "@playa-os/db";

import { requireApiScope } from "../../middleware/api-key-auth";
import { canAccessMemberRow, requireMember, resolveMemberTarget, scopeToMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { presentReferral } from "./referral-presenter";
import { createReferralRoute, getReferralRoute, listReferralsRoute } from "./referrals-routes";

// NOTE: there is no dedicated `referrals:*` scope in API_KEY_SCOPES, so the
// referral endpoints reuse `members:read` / `members:write` (referrals are
// member-facing resources). If referral-specific scopes are added later, swap
// the requireApiScope() calls here.

export const referralsRouter = new OpenAPIHono();

referralsRouter.use("*", ...withApiKeyAndMember());

referralsRouter.openapi(createReferralRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const body = c.req.valid("json");
  const referral = await createReferral(orgId, {
    // Member-scoped (PLA-1195): a member may only refer as themselves.
    referrerId: resolveMemberTarget(c, body.memberId),
    referredEmail: body.referredEmail,
    referredName: body.referredName ?? null,
  });
  if (!referral) {
    return c.json({ error: "Referring member not found in org", code: "NOT_FOUND" }, 404);
  }
  return c.json(presentReferral(referral), 201);
});

referralsRouter.openapi(listReferralsRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  // Member-scoped (PLA-1195): non-admins see only referrals they made.
  const rows = await listReferrals(orgId, { referrerId: scopeToMember(c) });
  return c.json(rows.map(presentReferral), 200);
});

referralsRouter.openapi(getReferralRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { id } = c.req.valid("param");
  const member = requireMember(c);
  const referral = await getReferralById(id, orgId);
  if (!referral || !canAccessMemberRow(member, referral.referrerId)) {
    return c.json({ error: "Referral not found", code: "NOT_FOUND" }, 404);
  }
  return c.json(presentReferral(referral), 200);
});
