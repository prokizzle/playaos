import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { createMemberForOrg, deactivateMemberForOrg, updateMemberForOrg } from "@playa-os/portal-data/members/admin";
import { authenticateEmbedAdminRequest } from "@playa-os/portal-infra/embed/auth";
import { Hono } from "hono";
import { z } from "zod";

/**
 * Admin embed surface for members (PLA-702, re-homed from the deleted root routes
 * src/app/api/embed/v1/admin/members/* — PLA-489). Mounted at /api/embed/v1/admin/
 * members. Bearer-only admin JWT (org + role from verified claims). CORS via the
 * global middleware in index.ts.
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

  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON", code: "invalid_json" }, 400);
  }

  const parsed = createSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid request body", code: "validation" }, 400);
  }

  const result = await createMemberForOrg({
    db: dbAdmin,
    orgId: auth.orgId,
    actorProfileId: auth.profileId,
    firstName: parsed.data.firstName,
    lastName: parsed.data.lastName,
    email: parsed.data.email,
    phone: parsed.data.phone ?? null,
    role: parsed.data.role,
    status: parsed.data.status,
  });

  if (!result.ok) {
    const status =
      result.code === "validation" ? 400 : result.code === "conflict" ? 409 : result.code === "plan_limit" ? 402 : 500;
    return c.json({ error: result.error, code: result.code }, status);
  }
  return c.json({ profileId: result.value.profileId }, 201);
});

embedAdminMembers.patch("/:id", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) {
    return c.json({ error: auth.error, code: "auth" }, auth.status);
  }

  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON", code: "invalid_json" }, 400);
  }

  const parsed = patchSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid request body", code: "validation" }, 400);
  }

  const id = c.req.param("id");

  if (parsed.data.status === "inactive") {
    const result = await deactivateMemberForOrg({
      db: dbAdmin,
      orgId: auth.orgId,
      actorProfileId: auth.profileId,
      profileId: id,
    });
    if (!result.ok) {
      const status = result.code === "not_found" ? 404 : result.code === "validation" ? 400 : 500;
      return c.json({ error: result.error, code: result.code }, status);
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
