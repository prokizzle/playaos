import type { NextRequest } from "next/server";

import { getDuesStatus } from "@playa-os/db";
import { authenticateEmbedSubmissionRequest } from "@playa-os/portal-infra/embed/auth";
import { Hono } from "hono";
import { z } from "zod";

const MyDuesStatusSchema = z.object({
  paymentStatus: z.string().nullable(),
  year: z.number().nullable(),
  amountOwed: z.string().nullable(),
  amountPaid: z.string().nullable(),
  balance: z.string().nullable(),
});

/**
 * Member-facing embed dues status. Auth = the ES256 popup token via
 * authenticateEmbedSubmissionRequest (X-Camp-Key + Bearer). Returns the caller's OWN
 * latest-year dues status; the org + member come from the verified token, never a param.
 */
const embedDues = new Hono();

embedDues.get("/me", async (c) => {
  const auth = await authenticateEmbedSubmissionRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) {
    return c.json({ error: auth.error, code: "auth" }, auth.status);
  }
  if (!auth.profileId) {
    return c.json({ error: "Member authentication required", code: "member_required" }, 401);
  }

  const rows = await getDuesStatus(auth.orgId, { userId: auth.profileId });
  const row = rows[0]; // getDuesStatus orders (userId asc, year desc); for this single userId → latest year first

  const body = MyDuesStatusSchema.parse({
    paymentStatus: row?.paymentStatus ?? null,
    year: row?.year ?? null,
    amountOwed: row?.amountOwed ?? null,
    amountPaid: row?.amountPaid ?? null,
    balance: row?.balance ?? null,
  });
  return c.json(body, 200);
});

export { embedDues };
