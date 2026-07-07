import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { updateMemberSelf } from "@playa-os/portal-data/members/self-update";
import { authenticateEmbedRequest } from "@playa-os/portal-infra/embed/auth";
import { Hono } from "hono";
import { z } from "zod";

/**
 * Member-self embed surface (PLA-700). Mounted at /api/embed/v1/members.
 * Bearer-authenticated member (Supabase JWT) — the member updates their OWN
 * profile. The profileId comes from the verified JWT, not a path param, so a
 * member cannot edit another member. CORS via the global middleware.
 */
const embedMembers = new Hono();

const selfUpdateSchema = z
  .object({
    bio: z.string().nullable().optional(),
    playaName: z.string().nullable().optional(),
    socialMedia: z.record(z.string(), z.unknown()).nullable().optional(),
    showSocialsInDirectory: z.boolean().optional(),
    phone: z.string().nullable().optional(),
    emergencyContactName: z.string().nullable().optional(),
    emergencyContactRelationship: z.string().nullable().optional(),
    emergencyContactPhone: z.string().nullable().optional(),
    profilePhotoPath: z.string().nullable().optional(),
    yearJoined: z.number().int().nullable().optional(),
  })
  .strict();

embedMembers.put("/self", async (c) => {
  const auth = await authenticateEmbedRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) {
    return c.json({ error: auth.error, code: "auth" }, auth.status);
  }

  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON", code: "invalid_json" }, 400);
  }

  const parsed = selfUpdateSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid request body", code: "validation" }, 400);
  }

  const result = await updateMemberSelf({
    db: dbAdmin,
    orgId: auth.orgId,
    profileId: auth.profileId,
    payload: parsed.data,
  });

  if (!result.ok) {
    const status = result.code === "not_found" ? 404 : result.code === "validation" ? 400 : 500;
    return c.json({ error: result.error, code: result.code }, status);
  }

  return c.json({ profileId: result.value.profileId }, 200);
});

export { embedMembers };
