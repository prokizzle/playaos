import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { applications, documentSignatures, documents } from "@playa-os/db/schema";
import { buildSignedPdf } from "@playa-os/portal-data/documents/signed-pdf";
import { assertEventWritable } from "@playa-os/portal-data/org/event-writable";
import { authenticateEmbedSubmissionRequest } from "@playa-os/portal-infra/embed/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { getSignedDownloadUrl, uploadFile } from "@playa-os/portal-infra/storage/client";
import { and, desc, eq, isNull, or, type SQL, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";

import { verifyWaiverSigningToken } from "../../lib/waiver-signing-token";
import { isEventReadOnlyError } from "../../middleware/event-read-only";
import { type ApplicantReadScope, resolveApplicantReadScope } from "./applicant-scope";
import { parseEmbedJsonBody } from "./parse-body";

/**
 * Waiver embed surface (PLA-588, re-homed from the deleted root routes — see
 * docs/superpowers/specs/2026-06-04-waivers-embed-api-design.md). Mounted at
 * /api/embed/v1/waivers. CORS/OPTIONS handled by the global cors middleware in
 * index.ts. Auth via authenticateEmbedSubmissionRequest (X-Camp-Key + optional
 * PlayaOS Bearer); it only reads request.headers, so c.req.raw is passed.
 * Signing needs proof of the application (playa-0i3qp.11.74): a Bearer member may sign only their
 * own application; an anonymous caller must send the signingToken the application submit returned.
 * Reading a signature's status or PDF needs the same proof (playa-0i3qp.11.75): the PDF carries the
 * signer's name, IP and signature image. The anonymous token travels in the X-Signing-Token header,
 * not the query string, so it stays out of URLs and request logs.
 */

const PNG_DATA_URL = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const signSchema = z.object({
  waiverId: z.string().regex(UUID_RE, "waiverId must be a UUID"),
  applicationId: z.string().regex(UUID_RE, "applicationId must be a UUID"),
  signerName: z.string().min(1, "signerName is required"),
  signatureImageData: z.string().regex(PNG_DATA_URL, "signatureImageData must be a base64 PNG data URL"),
  /** Returned by the anonymous application submit; required when the request has no Bearer. */
  signingToken: z.string().min(1).max(1024).optional(),
});

const SIGNING_TOKEN_HEADER = "x-signing-token";

type Denied = { status: 401 | 403 | 404; error: string; code: string };

const TOKEN_REQUIRED: Denied = {
  status: 401,
  error: "Reading a waiver signature requires a Bearer token or the signingToken returned by the application submit",
  code: "signing_token_required",
};

/** An anonymous read is allowed only with a signing token issued for this org and application. */
function anonymousReadDenied(orgId: string, applicationId: string | null, token: string | undefined): Denied | null {
  if (!applicationId || !token || !verifyWaiverSigningToken(token, orgId, applicationId)) return TOKEN_REQUIRED;
  return null;
}

/**
 * Every refusal after authentication. One response for "missing" and "not yours", so a caller cannot
 * tell which application or signature ids exist.
 */
const FORBIDDEN: Denied = { status: 403, error: "Not allowed to read this waiver signature", code: "forbidden" };

/** A member reads only an application in this org that they own. */
async function memberApplicationDenied(
  orgId: string,
  profileId: string,
  applicationId: string,
): Promise<Denied | null> {
  const application = await dbAdmin.query.applications.findFirst({
    columns: { userId: true },
    where: and(eq(applications.id, applicationId), eq(applications.orgId, orgId)),
  });
  return application?.userId === profileId ? null : FORBIDDEN;
}

function decodeDataUrl(dataUrl: string): Buffer {
  return Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ""), "base64");
}

function isUniqueViolation(e: unknown): boolean {
  return typeof e === "object" && e !== null && "code" in e && (e as { code?: string }).code === "23505";
}

/**
 * The active waiver for the scope the application form submits to (ADR-132, playa-0i3qp.11.3.20):
 * the event's own waiver, else one with no event for the same year; on the annual path, the year's
 * event-less waiver. Never the server clock.
 */
function waiverScope(scope: ApplicantReadScope): SQL | undefined {
  const annual = and(isNull(documents.eventId), eq(documents.year, scope.year));
  return scope.eventId ? or(eq(documents.eventId, scope.eventId), annual) : annual;
}

/** An event-owned waiver wins over an event-less one. */
const eventOwnedFirst = sql`${documents.eventId} IS NULL`;

const embedWaivers = new Hono();

embedWaivers.get("/:orgId/active", async (c) => {
  const authResult = await authenticateEmbedSubmissionRequest(c.req.raw as unknown as NextRequest);
  if (authResult.error !== null) {
    return c.json({ error: authResult.error, code: "auth" }, authResult.status);
  }
  if (c.req.param("orgId") !== authResult.orgId) {
    return c.json({ error: "Camp key does not match requested org", code: "org_mismatch" }, 401);
  }

  const resolved = await resolveApplicantReadScope(c, authResult.orgId);
  if ("response" in resolved) return resolved.response;
  const waiver = await dbAdmin.query.documents.findFirst({
    where: and(
      eq(documents.orgId, authResult.orgId),
      eq(documents.documentType, "waiver"),
      eq(documents.isActive, true),
      waiverScope(resolved.scope),
    ),
    orderBy: [eventOwnedFirst, desc(documents.version)],
    columns: { id: true, version: true, name: true, year: true, content: true },
  });

  if (!waiver) {
    return c.json({ error: "No active waiver", code: "no_active_waiver" }, 404);
  }
  return c.json(waiver, 200);
});

embedWaivers.post("/sign", async (c) => {
  const authResult = await authenticateEmbedSubmissionRequest(c.req.raw as unknown as NextRequest);
  if (authResult.error !== null) {
    return c.json({ error: authResult.error, code: "auth" }, authResult.status);
  }

  const parsed = await parseEmbedJsonBody(c, signSchema, "Invalid request body");
  if (!parsed.ok) return parsed.response;
  const { waiverId, applicationId, signerName, signatureImageData, signingToken } = parsed.data;

  // playa-0i3qp.11.74: the camp key proves only the org. An anonymous caller must also hold the
  // signing token the submit issued for this application; checked before any lookup so a missing or
  // wrong token learns nothing about which ids exist.
  if (
    authResult.profileId === null &&
    (!signingToken || !verifyWaiverSigningToken(signingToken, authResult.orgId, applicationId))
  ) {
    return c.json(
      {
        error: "Anonymous signing requires the signingToken returned by the application submit",
        code: "signing_token_required",
      },
      401,
    );
  }

  const waiver = await dbAdmin.query.documents.findFirst({
    columns: { id: true, orgId: true, source: true, filePath: true, content: true, eventId: true, year: true },
    where: and(
      eq(documents.id, waiverId),
      eq(documents.orgId, authResult.orgId),
      eq(documents.documentType, "waiver"),
      eq(documents.isActive, true),
    ),
  });
  if (!waiver) {
    return c.json({ error: "Waiver not found or inactive", code: "not_found" }, 404);
  }

  const application = await dbAdmin.query.applications.findFirst({
    columns: { id: true, eventId: true, userId: true },
    where: and(eq(applications.id, applicationId), eq(applications.orgId, authResult.orgId)),
  });
  if (!application) {
    return c.json({ error: "Application not found", code: "not_found" }, 404);
  }
  // A member signs only their own application.
  if (authResult.profileId !== null && application.userId !== authResult.profileId) {
    return c.json({ error: "This application belongs to another member", code: "forbidden" }, 403);
  }

  // Reuse the sanitized client IP the auth helper already derived (and rate-limited
  // on) so the audit record matches — rather than re-parsing the headers here.
  const ipAddress = authResult.ip;

  let inserted: { id: string };
  try {
    inserted = await dbAdmin.transaction(async (tx) => {
      // ADR-132: an archived event is read-only, and a signature is a write to it. The signature
      // takes the document's event, else the application's (sync_document_signature_event_id), so
      // check that one, FOR SHARE until commit so an archive in flight waits. A legacy event-less
      // waiver signed for an event-less application has no event and is not checked.
      await assertEventWritable(tx, authResult.orgId, waiver.eventId ?? application.eventId);
      const [row] = await tx
        .insert(documentSignatures)
        .values({
          documentId: waiverId,
          applicationId,
          userId: authResult.profileId ?? null,
          orgId: authResult.orgId,
          signerName,
          signatureType: "drawn",
          ipAddress,
        })
        .returning({ id: documentSignatures.id });
      return row;
    });
  } catch (e) {
    if (isEventReadOnlyError(e)) {
      return c.json({ error: "This event is archived and no longer accepts signatures", code: "event_read_only" }, 403);
    }
    if (isUniqueViolation(e)) {
      return c.json({ error: "Already signed", code: "already_signed" }, 409);
    }
    logError(e, { action: "embed/waivers/sign/insert" });
    return c.json({ error: "Failed to record signature", code: "insert_failed" }, 500);
  }

  const sigPath = `${authResult.orgId}/${inserted.id}.png`;
  try {
    const { path } = await uploadFile("signature-images", sigPath, decodeDataUrl(signatureImageData), "image/png");
    await dbAdmin
      .update(documentSignatures)
      .set({ signatureImagePath: path })
      .where(eq(documentSignatures.id, inserted.id));
  } catch (e) {
    logError(e, { action: "embed/waivers/sign/uploadSignature", extra: { sigId: inserted.id } });
  }

  try {
    const { pdfPath } = await buildSignedPdf({
      document: {
        id: waiver.id,
        orgId: waiver.orgId,
        source: (waiver.source ?? "generated") as "generated" | "uploaded",
        filePath: waiver.filePath ?? null,
        content: (waiver.content ?? null) as never,
        eventId: waiver.eventId,
        year: waiver.year,
      },
      signature: {
        id: inserted.id,
        signerName,
        signedAt: new Date().toISOString(),
        ipAddress,
        signatureType: "drawn",
        signatureImagePath: sigPath,
      },
    });
    await dbAdmin
      .update(documentSignatures)
      .set({ signedPdfPath: pdfPath })
      .where(eq(documentSignatures.id, inserted.id));
  } catch (e) {
    logError(e, { action: "embed/waivers/sign/buildSignedPdf", extra: { sigId: inserted.id } });
  }

  return c.json({ signatureId: inserted.id }, 201);
});

embedWaivers.get("/:orgId/status", async (c) => {
  const authResult = await authenticateEmbedSubmissionRequest(c.req.raw as unknown as NextRequest);
  if (authResult.error !== null) {
    return c.json({ error: authResult.error, code: "auth" }, authResult.status);
  }
  if (c.req.param("orgId") !== authResult.orgId) {
    return c.json({ error: "Camp key does not match requested org", code: "org_mismatch" }, 401);
  }

  const applicationId = c.req.query("applicationId") ?? null;
  const denied =
    authResult.profileId === null
      ? anonymousReadDenied(authResult.orgId, applicationId, c.req.header(SIGNING_TOKEN_HEADER))
      : applicationId
        ? await memberApplicationDenied(authResult.orgId, authResult.profileId, applicationId)
        : null;
  if (denied) return c.json({ error: denied.error, code: denied.code }, denied.status);

  const resolved = await resolveApplicantReadScope(c, authResult.orgId);
  if ("response" in resolved) return resolved.response;
  const waiver = await dbAdmin.query.documents.findFirst({
    where: and(
      eq(documents.orgId, authResult.orgId),
      eq(documents.documentType, "waiver"),
      eq(documents.isActive, true),
      waiverScope(resolved.scope),
    ),
    orderBy: [eventOwnedFirst, desc(documents.version)],
    columns: { id: true, version: true },
  });
  if (!waiver) {
    return c.json({ error: "No active waiver", code: "no_active_waiver" }, 404);
  }

  // An anonymous applicationId was proven by its token, and reads only anonymous signatures: the
  // submit can issue a token for an existing applicant's draft, which a member may have signed with
  // their Bearer. A member's applicationId was checked to be their own.
  const anchor =
    authResult.profileId === null
      ? and(eq(documentSignatures.applicationId, applicationId as string), isNull(documentSignatures.userId))
      : applicationId
        ? eq(documentSignatures.applicationId, applicationId)
        : eq(documentSignatures.userId, authResult.profileId);

  // On the event path the signature must be the event's own. Two events of a year can fall back to
  // the same event-less waiver, and a signature takes the document's event, else its application's
  // (sync_document_signature_event_id), so one signed for event A must not answer for event B.
  const eventId = resolved.scope.eventId;
  const signature = await dbAdmin.query.documentSignatures.findFirst({
    where: and(
      eq(documentSignatures.orgId, authResult.orgId),
      eq(documentSignatures.documentId, waiver.id),
      anchor,
      eventId ? eq(documentSignatures.eventId, eventId) : undefined,
    ),
    columns: { id: true, signedAt: true },
  });

  return c.json(
    {
      waiverId: waiver.id,
      version: waiver.version,
      signed: Boolean(signature),
      signedAt: signature?.signedAt ?? null,
      signatureId: signature?.id ?? null,
    },
    200,
  );
});

embedWaivers.get("/:orgId/signatures/:signatureId/pdf", async (c) => {
  const authResult = await authenticateEmbedSubmissionRequest(c.req.raw as unknown as NextRequest);
  if (authResult.error !== null) {
    return c.json({ error: authResult.error, code: "auth" }, authResult.status);
  }
  if (c.req.param("orgId") !== authResult.orgId) {
    return c.json({ error: "Camp key does not match requested org", code: "org_mismatch" }, 401);
  }

  const applicationId = c.req.query("applicationId") ?? null;
  if (authResult.profileId === null) {
    const denied = anonymousReadDenied(authResult.orgId, applicationId, c.req.header(SIGNING_TOKEN_HEADER));
    if (denied) return c.json({ error: denied.error, code: denied.code }, denied.status);
  }

  const signatureId = c.req.param("signatureId");
  const signature = await dbAdmin.query.documentSignatures.findFirst({
    where: and(eq(documentSignatures.id, signatureId), eq(documentSignatures.orgId, authResult.orgId)),
    columns: { id: true, userId: true, applicationId: true, signedPdfPath: true },
  });

  if (!signature || !(await canReadSignature(authResult.orgId, authResult.profileId, applicationId, signature))) {
    return c.json({ error: FORBIDDEN.error, code: FORBIDDEN.code }, FORBIDDEN.status);
  }

  if (!signature.signedPdfPath) {
    return c.json({ error: "PDF not ready", code: "pdf_not_ready" }, 404);
  }

  const url = await getSignedDownloadUrl("signed-pdfs", signature.signedPdfPath, 3600);
  return c.json({ url }, 200);
});

/**
 * Anonymous: an anonymous signature on the token's application. A member's Bearer signature is never
 * readable by token, since the submit can issue one for that member's draft. Member: they signed it,
 * or it belongs to an application they own. A Bearer caller's applicationId query is ignored.
 */
async function canReadSignature(
  orgId: string,
  profileId: string | null,
  tokenApplicationId: string | null,
  signature: { userId: string | null; applicationId: string | null },
): Promise<boolean> {
  if (profileId === null) {
    return (
      signature.userId === null && signature.applicationId !== null && signature.applicationId === tokenApplicationId
    );
  }
  if (signature.userId === profileId) return true;
  if (!signature.applicationId) return false;
  return (await memberApplicationDenied(orgId, profileId, signature.applicationId)) === null;
}

export { embedWaivers };
