import type { NextRequest } from "next/server";

import { getMemberDuesBalance } from "@playa-os/portal-data/payments/dues-scope";
import { authenticateEmbedSubmissionRequest } from "@playa-os/portal-infra/embed/auth";
import { Hono } from "hono";
import { z } from "zod";

import { resolveEmbedYearedEventScope } from "../../lib/event-scope";

const MyDuesStatusSchema = z.object({
  paymentStatus: z.string().nullable(),
  year: z.number().nullable(),
  amountOwed: z.string().nullable(),
  amountPaid: z.string().nullable(),
  balance: z.string().nullable(),
});

/**
 * Member-facing embed dues status. Auth = the ES256 popup token via
 * authenticateEmbedSubmissionRequest (X-Camp-Key + Bearer). Returns the caller's OWN dues status
 * for the org's configured active camp year; the org + member come from the verified token, never
 * a param. The year resolves like any year-only request (ADR-132): one event reads that event's
 * balance, no event reads the annual ledger, several events fail with 409 EVENT_REQUIRED listing only
 * published events, a draft-only year is 404, and no configured active year is 400.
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

  const scope = await resolveEmbedYearedEventScope(auth.orgId, {});
  const row = await getMemberDuesBalance(
    auth.orgId,
    auth.profileId,
    scope.kind === "event" ? { year: scope.year, eventId: scope.event.id } : { year: scope.year },
  );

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
