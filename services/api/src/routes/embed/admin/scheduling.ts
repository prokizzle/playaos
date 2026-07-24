import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { getInterviewerAvailability, setInterviewerAvailability } from "@playa-os/portal-data/scheduling/availability";
import { authenticateEmbedAdminRequest } from "@playa-os/portal-infra/embed/auth";
import { Hono } from "hono";
import { z } from "zod";

import { parseEmbedJsonBody } from "../parse-body";

/**
 * Admin embed surface for interview scheduling availability (PLA-713).
 * Mounted at /api/embed/v1/admin/scheduling. Bearer-only admin JWT.
 * Per-interviewer availability windows — get + set.
 */
const embedAdminScheduling = new Hono();

const availabilityWindowSchema = z.object({
  dayOfWeek: z.number().int().min(0).max(6),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
});

const setAvailabilitySchema = z.object({
  windows: z.array(availabilityWindowSchema),
});

embedAdminScheduling.get("/availability/:userId", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) return c.json({ error: auth.error, code: "auth" }, auth.status);
  const windows = await getInterviewerAvailability(dbAdmin, auth.orgId, c.req.param("userId"));
  return c.json({ windows }, 200);
});

embedAdminScheduling.put("/availability/:userId", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) return c.json({ error: auth.error, code: "auth" }, auth.status);

  const parsed = await parseEmbedJsonBody(c, setAvailabilitySchema, "Invalid request body");
  if (!parsed.ok) return parsed.response;

  const result = await setInterviewerAvailability(dbAdmin, auth.orgId, c.req.param("userId"), parsed.data);
  return c.json({ windows: result }, 200);
});

export { embedAdminScheduling };
