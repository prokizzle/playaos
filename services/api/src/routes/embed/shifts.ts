import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { cancelShiftSignup, signUpForShift } from "@playa-os/portal-data/shifts/signup";
import { authenticateEmbedRequest } from "@playa-os/portal-infra/embed/auth";
import { Hono } from "hono";
import { z } from "zod";

import { parseEmbedJsonBody } from "./parse-body";

const embedShifts = new Hono();

const signupSchema = z.object({ shiftId: z.string(), role: z.string().optional() });

type SignupFailureCode = Extract<Awaited<ReturnType<typeof signUpForShift>>, { ok: false }>["code"];

/** HTTP status per signup failure; `not_participant` is a 403 (ADR-132), never a 500. */
const SIGNUP_ERROR_STATUS = {
  already_started: 400,
  not_published: 400,
  not_participant: 403,
  event_read_only: 403,
  // The event path's gates (playa-0i3qp.11.70): scheduling off is a permission outcome, travel is input.
  feature_disabled: 403,
  attendance_required: 400,
  outside_attendance: 400,
  shift_not_found: 404,
  already_signed_up: 409,
  internal: 500,
} as const satisfies Record<SignupFailureCode, 400 | 403 | 404 | 409 | 500>;

/**
 * Embed auth admits pending and other non-active profiles; the portal's shift writers require
 * `active`, so the embed writes do too (playa-0i3qp.11.71). Checked before any writer runs.
 */
export const INACTIVE_MEMBER_SHIFT_ERROR = "Only active members can sign up for or cancel shifts";

embedShifts.post("/signup", async (c) => {
  const auth = await authenticateEmbedRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) return c.json({ error: auth.error, code: "auth" }, auth.status);
  if (auth.profileStatus !== "active") return c.json({ error: INACTIVE_MEMBER_SHIFT_ERROR, code: "FORBIDDEN" }, 403);

  const parsed = await parseEmbedJsonBody(c, signupSchema);
  if (!parsed.ok) return parsed.response;

  const result = await signUpForShift({
    db: dbAdmin,
    orgId: auth.orgId,
    userId: auth.profileId,
    shiftId: parsed.data.shiftId,
    role: parsed.data.role,
  });
  if (!result.ok) {
    return c.json({ error: result.error, code: result.code }, SIGNUP_ERROR_STATUS[result.code]);
  }
  return c.json(result.value, result.value.waitlisted ? 200 : 201);
});

embedShifts.delete("/signups/:signupId", async (c) => {
  const auth = await authenticateEmbedRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) return c.json({ error: auth.error, code: "auth" }, auth.status);
  if (auth.profileStatus !== "active") return c.json({ error: INACTIVE_MEMBER_SHIFT_ERROR, code: "FORBIDDEN" }, 403);

  const result = await cancelShiftSignup({
    db: dbAdmin,
    orgId: auth.orgId,
    userId: auth.profileId,
    signupId: c.req.param("signupId"),
  });
  if (!result.ok) {
    const status =
      result.code === "shift_already_started"
        ? 400
        : result.code === "not_your_signup" || result.code === "event_read_only"
          ? 403
          : result.code === "signup_not_found"
            ? 404
            : 500;
    return c.json({ error: result.error, code: result.code }, status);
  }
  return c.json(result.value, 200);
});

export { embedShifts };
