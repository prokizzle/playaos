import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { cancelShiftSignup, signUpForShift } from "@playa-os/portal-data/shifts/signup";
import { authenticateEmbedRequest } from "@playa-os/portal-infra/embed/auth";
import { Hono } from "hono";
import { z } from "zod";

const embedShifts = new Hono();

const signupSchema = z.object({ shiftId: z.string(), role: z.string().optional() });

embedShifts.post("/signup", async (c) => {
  const auth = await authenticateEmbedRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) return c.json({ error: auth.error, code: "auth" }, auth.status);

  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON", code: "invalid_json" }, 400);
  }
  const parsed = signupSchema.safeParse(raw);
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message, code: "validation" }, 400);

  const result = await signUpForShift({
    db: dbAdmin,
    orgId: auth.orgId,
    userId: auth.profileId,
    shiftId: parsed.data.shiftId,
    role: parsed.data.role,
  });
  if (!result.ok) {
    const status =
      result.code === "already_started"
        ? 400
        : result.code === "already_signed_up"
          ? 409
          : result.code === "not_published"
            ? 400
            : result.code === "shift_not_found"
              ? 404
              : 500;
    return c.json({ error: result.error, code: result.code }, status);
  }
  return c.json(result.value, result.value.waitlisted ? 200 : 201);
});

embedShifts.delete("/signups/:signupId", async (c) => {
  const auth = await authenticateEmbedRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) return c.json({ error: auth.error, code: "auth" }, auth.status);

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
        : result.code === "not_your_signup"
          ? 403
          : result.code === "signup_not_found"
            ? 404
            : 500;
    return c.json({ error: result.error, code: result.code }, status);
  }
  return c.json(result.value, 200);
});

export { embedShifts };
