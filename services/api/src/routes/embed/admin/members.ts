import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { createMemberForOrg, deactivateMemberForOrg, updateMemberForOrg } from "@playa-os/portal-data/members/admin";
import { authenticateEmbedAdminRequest } from "@playa-os/portal-infra/embed/auth";
import { Hono } from "hono";
import { z } from "zod";

import { parseEmbedJsonBody } from "../parse-body";

const CREATE_ERROR_STATUS: Partial<Record<string, 400 | 402 | 403 | 409>> = {
  validation: 400,
  forbidden: 403,
  conflict: 409,
  plan_limit: 402,
};
const DEACTIVATE_ERROR_STATUS: Partial<Record<string, 400 | 403 | 404>> = {
  not_found: 404,
  validation: 400,
  forbidden: 403,
};

/**
 * Admin embed surface for members (PLA-702, re-homed from the deleted root routes
 * src/app/api/embed/v1/admin/members/* — PLA-489). Mounted at /api/embed/v1/admin/
 * members. Bearer-only admin JWT (org + role from verified claims). CORS via the
 * global middleware in index.ts.
 *
 * @deprecated Prefer `/api/v1` POST/PATCH `/members` (org key + X-PlayaOS-Member-Token,
 * ADR-087 / PLA-1203). This alias keeps the old Bearer-JWT auth until cutover.
 */
const embedAdminMembers = new Hono();

const createSchema = z.object({
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  email: z.string().email(),
  phone: z.string().nullable().optional(),
  role: z.enum(["member", "admin", "super_admin"]).optional(),
  status: z.string().optional(),
});

const patchSchema = z.object({
  firstName: z.string().min(1).optional(),
  lastName: z.string().min(1).optional(),
  phone: z.string().nullable().optional(),
  status: z.literal("inactive").optional(),
});

embedAdminMembers.post("/", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) {
    return c.json({ error: auth.error, code: "auth" }, auth.status);
  }

  const parsed = await parseEmbedJsonBody(c, createSchema, "Invalid request body");
  if (!parsed.ok) return parsed.response;

  const result = await createMemberForOrg({
    db: dbAdmin,
    orgId: auth.orgId,
    actorProfileId: auth.profileId,
    actorRole: auth.role,
    firstName: parsed.data.firstName,
    lastName: parsed.data.lastName,
    email: parsed.data.email,
    phone: parsed.data.phone ?? null,
    role: parsed.data.role,
    status: parsed.data.status,
  });

  if (!result.ok) {
    return c.json({ error: result.error, code: result.code }, CREATE_ERROR_STATUS[result.code] ?? 500);
  }
  return c.json({ profileId: result.value.profileId }, 201);
});

embedAdminMembers.patch("/:id", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) {
    return c.json({ error: auth.error, code: "auth" }, auth.status);
  }

  const parsed = await parseEmbedJsonBody(c, patchSchema, "Invalid request body");
  if (!parsed.ok) return parsed.response;

  const id = c.req.param("id");

  if (parsed.data.status === "inactive") {
    const result = await deactivateMemberForOrg({
      db: dbAdmin,
      orgId: auth.orgId,
      actorProfileId: auth.profileId,
      actorRole: auth.role,
      profileId: id,
    });
    if (!result.ok) {
      return c.json({ error: result.error, code: result.code }, DEACTIVATE_ERROR_STATUS[result.code] ?? 500);
    }
    return c.json({ profileId: result.value.profileId, status: result.value.status }, 200);
  }

  const result = await updateMemberForOrg({
    db: dbAdmin,
    orgId: auth.orgId,
    actorProfileId: auth.profileId,
    profileId: id,
    firstName: parsed.data.firstName,
    lastName: parsed.data.lastName,
    phone: parsed.data.phone,
  });
  if (!result.ok) {
    const status = result.code === "not_found" ? 404 : result.code === "validation" ? 400 : 500;
    return c.json({ error: result.error, code: result.code }, status);
  }
  return c.json({ profileId: result.value.profileId }, 200);
});

export { embedAdminMembers };
