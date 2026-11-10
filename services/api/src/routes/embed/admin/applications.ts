import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { addNote, getAnnotations, setScore, setTags } from "@playa-os/portal-data/applications/annotations";
import {
  type TransitionApplicationErrorCode,
  transitionApplicationForOrg,
} from "@playa-os/portal-data/applications/transition";
import { APPLICATION_STATUSES } from "@playa-os/portal-data/contracts";
import { authenticateEmbedAdminRequest } from "@playa-os/portal-infra/embed/auth";
import { Hono } from "hono";
import { z } from "zod";

import { withWritableApplicationEvent } from "../../../lib/application-event-writable";
import { NotFoundError } from "../../../lib/errors";
import { isEventReadOnlyError } from "../../../middleware/event-read-only";
import { parseEmbedJsonBody } from "../parse-body";

/**
 * Admin embed surface for applications (PLA-702, re-homed from the deleted root
 * route src/app/api/embed/v1/admin/applications/[id]/route.ts — PLA-489). Mounted
 * at /api/embed/v1/admin/applications. Bearer-only admin JWT (no X-Camp-Key — org
 * + role come from the verified claims). CORS via the global middleware in index.ts.
 */
const embedAdminApplications = new Hono();

/**
 * HTTP status per `transitionApplicationForOrg` failure. `event_read_only` (archived event,
 * ADR-128/132) is 403 with the lowercase embed code, like the other embed read-only refusals.
 * `event_full` (an approval into a full event, playa-0i3qp.11.59) is 409 with its lowercase code.
 */
const TRANSITION_STATUS = {
  not_found: 404,
  capacity: 409,
  event_read_only: 403,
  event_full: 409,
  invalid_transition: 400,
  conflict: 409,
  internal: 500,
} as const satisfies Record<TransitionApplicationErrorCode, number>;

const transitionSchema = z.object({
  to: z.enum(APPLICATION_STATUSES),
  rejectionReason: z.string().optional(),
  notify: z.boolean().optional(),
});

embedAdminApplications.patch("/:id", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) {
    return c.json({ error: auth.error, code: "auth" }, auth.status);
  }

  const parsed = await parseEmbedJsonBody(c, transitionSchema, "Invalid request body");
  if (!parsed.ok) return parsed.response;

  const result = await transitionApplicationForOrg({
    db: dbAdmin,
    orgId: auth.orgId,
    applicationId: c.req.param("id"),
    to: parsed.data.to,
    actorProfileId: auth.profileId,
    rejectionReason: parsed.data.rejectionReason,
    notify: parsed.data.notify,
  });

  if (!result.ok) {
    return c.json({ error: result.error, code: result.code }, TRANSITION_STATUS[result.code]);
  }

  return c.json({ applicationId: result.value.applicationId, status: result.value.status }, 200);
});

// ── Annotations routes (PLA-698) ──

const ANNOTATION_STATUS = {
  not_found: 404,
  validation: 400,
  internal: 500,
} as const;

/**
 * Run an annotation write behind the application event's archived check (ADR-128/132). A refusal
 * answers 403 with the lowercase embed code, a missing event 404, like the transition PATCH above.
 */
async function annotationWrite<T>(
  orgId: string,
  applicationId: string,
  write: Parameters<typeof withWritableApplicationEvent<T>>[2],
): Promise<{ ok: true; result: T } | { ok: false; body: { error: string; code: string }; status: 403 | 404 }> {
  try {
    return { ok: true, result: await withWritableApplicationEvent(orgId, applicationId, write) };
  } catch (error) {
    if (isEventReadOnlyError(error)) {
      return {
        ok: false,
        body: { error: "This event is archived and read-only", code: "event_read_only" },
        status: 403,
      };
    }
    if (error instanceof NotFoundError) {
      return { ok: false, body: { error: "Event not found", code: "not_found" }, status: 404 };
    }
    throw error;
  }
}

embedAdminApplications.get("/:id/annotations", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) return c.json({ error: auth.error, code: "auth" }, auth.status);
  const result = await getAnnotations({ db: dbAdmin, orgId: auth.orgId, applicationId: c.req.param("id") });
  if (!result.ok) return c.json({ error: result.error, code: result.code }, ANNOTATION_STATUS[result.code]);
  return c.json(result.value, 200);
});

const noteSchema = z.object({ body: z.string().min(1) });
embedAdminApplications.post("/:id/notes", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) return c.json({ error: auth.error, code: "auth" }, auth.status);
  const parsed = await parseEmbedJsonBody(c, noteSchema, "Invalid body");
  if (!parsed.ok) return parsed.response;
  const applicationId = c.req.param("id");
  const written = await annotationWrite(auth.orgId, applicationId, (tx) =>
    addNote({
      db: tx,
      orgId: auth.orgId,
      applicationId,
      authorId: auth.profileId,
      authorName: auth.name,
      body: parsed.data.body,
    }),
  );
  if (!written.ok) return c.json(written.body, written.status);
  const result = written.result;
  if (!result.ok) return c.json({ error: result.error, code: result.code }, ANNOTATION_STATUS[result.code]);
  return c.json(result.value, 201);
});

const tagsSchema = z.object({ tags: z.array(z.string()) });
embedAdminApplications.put("/:id/tags", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) return c.json({ error: auth.error, code: "auth" }, auth.status);
  const parsed = await parseEmbedJsonBody(c, tagsSchema, "Invalid body");
  if (!parsed.ok) return parsed.response;
  const applicationId = c.req.param("id");
  const written = await annotationWrite(auth.orgId, applicationId, (tx) =>
    setTags({ db: tx, orgId: auth.orgId, applicationId, tags: parsed.data.tags }),
  );
  if (!written.ok) return c.json(written.body, written.status);
  const result = written.result;
  if (!result.ok) return c.json({ error: result.error, code: result.code }, ANNOTATION_STATUS[result.code]);
  return c.json(result.value, 200);
});

const scoreSchema = z.object({ value: z.number().int().min(1).max(5) });
embedAdminApplications.put("/:id/scores", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) return c.json({ error: auth.error, code: "auth" }, auth.status);
  const parsed = await parseEmbedJsonBody(c, scoreSchema, "Invalid body");
  if (!parsed.ok) return parsed.response;
  const applicationId = c.req.param("id");
  const written = await annotationWrite(auth.orgId, applicationId, (tx) =>
    setScore({
      db: tx,
      orgId: auth.orgId,
      applicationId,
      adminId: auth.profileId,
      adminName: auth.name,
      value: parsed.data.value,
    }),
  );
  if (!written.ok) return c.json(written.body, written.status);
  const result = written.result;
  if (!result.ok) return c.json({ error: result.error, code: result.code }, ANNOTATION_STATUS[result.code]);
  return c.json(result.value, 200);
});

export { embedAdminApplications };
