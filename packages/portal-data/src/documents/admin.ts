import { deleteDocument as deleteDocumentRows } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { documentSignatures, documents, events, organizations, profiles } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { createSignedUploadUrl, deleteFile, getSignedDownloadUrl } from "@playa-os/portal-infra/storage/client";
import { and, countDistinct, desc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";

import { documentWaiverScope } from "../waivers/document-scope";
import { interpolateWaiverContent, interpolateWaiverString, type WaiverVars } from "../waivers/interpolate";
import { parseWaiverContent, type WaiverContent } from "../waivers/types";
import { getWaiverVars, waiverVarsFor } from "../waivers/vars";
import { renderContractHtml } from "./contract-template";
import { documentReadableByMember } from "./member-event-access";
import { listMemberPastResources, pastResourceReadableByMember } from "./member-past-resources";
import { groupPastResources } from "./past-resource-groups";
import { randomUUID } from "node:crypto";

export class DocumentOperationError extends Error {
  constructor(
    public code: "not_found" | "validation",
    message: string,
  ) {
    super(message);
  }
}
export interface ContractSection {
  id?: string;
  title: string;
  bodyHtml: string;
  sortOrder: number;
}

export function validateDocumentFilePath(path: string | null | undefined, orgId: string) {
  if (
    path &&
    (!path.startsWith(`${orgId}/`) ||
      path.split("/").some((part) => part === ".." || part === ".") ||
      path.includes("\\"))
  ) {
    throw new DocumentOperationError("validation", "Document file must belong to this camp");
  }
}

export async function createDocumentUploadUrl(orgId: string, input: { fileName: string; contentType: string }) {
  const extensions: Record<string, string> = {
    "application/pdf": "pdf",
    "application/msword": "doc",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
    "video/mp4": "mp4",
    "video/webm": "webm",
    "video/ogg": "ogv",
    "video/quicktime": "mov",
  };
  const ext = extensions[input.contentType];
  if (!ext) throw new DocumentOperationError("validation", "Unsupported document upload type");
  const key = `${orgId}/documents/${randomUUID()}.${ext}`;
  const signed = await createSignedUploadUrl("documents", key, { upsert: false });
  return { uploadUrl: signed.signedUrl, path: signed.path, token: signed.token, key };
}

export async function getContractSections(orgId: string, id: string) {
  const document = await dbAdmin.query.documents.findFirst({
    where: and(eq(documents.id, id), eq(documents.orgId, orgId)),
  });
  if (!document) throw new DocumentOperationError("not_found", "Document not found");
  const parsed = parseWaiverContent(document.content);
  if (!parsed.success) return [];
  return contractSectionsFromContent(parsed.data);
}

function contractSectionsFromContent(content: WaiverContent) {
  return content.sections.map((section, index) => ({
    id: section.id,
    title: section.heading,
    bodyHtml:
      section.format === "html"
        ? section.body
        : section.body.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br />"),
    sortOrder: index,
  }));
}

export async function saveContractSections(orgId: string, id: string, sections: ContractSection[]) {
  return dbAdmin.transaction(async (tx) => {
    const [document] = await tx
      .select({ name: documents.name })
      .from(documents)
      .where(and(eq(documents.id, id), eq(documents.orgId, orgId)))
      .for("update");
    if (!document) throw new DocumentOperationError("not_found", "Document not found");
    const ordered = [...sections].sort((a, b) => a.sortOrder - b.sortOrder);
    const content = {
      title: document.name,
      sections: ordered.map((section) => ({
        id: section.id ?? randomUUID(),
        heading: section.title,
        body: section.bodyHtml,
        format: "html" as const,
        required: true,
      })),
    };
    await tx
      .update(documents)
      .set({ content, source: "generated" })
      .where(and(eq(documents.id, id), eq(documents.orgId, orgId)));
    return content.sections.map((section, index) => ({
      id: section.id,
      title: section.heading,
      bodyHtml: section.body,
      sortOrder: index,
    }));
  });
}

export interface RenderDocumentOptions {
  /**
   * The year {{eventYear}} shows, over the document's own scope. A past resource passes the year its
   * group is listed under (its placement year), so the hub and the portal preview agree.
   */
  eventYear?: number;
}

async function contractVars(
  orgId: string,
  document: Parameters<typeof documentWaiverScope>[1],
  options: RenderDocumentOptions,
): Promise<WaiverVars> {
  const vars = await getWaiverVars(orgId, await documentWaiverScope(orgId, document));
  return options.eventYear === undefined ? vars : { ...vars, eventYear: options.eventYear };
}

export async function renderDocumentContract(orgId: string, id: string, options: RenderDocumentOptions = {}) {
  const document = await dbAdmin.query.documents.findFirst({
    where: and(eq(documents.id, id), eq(documents.orgId, orgId)),
  });
  if (!document) throw new DocumentOperationError("not_found", "Document not found");
  if (typeof document.content === "string") {
    return { html: interpolateWaiverString(document.content, await contractVars(orgId, document, options)) };
  }
  const org = await loadContractOrg(orgId);
  const parsed = parseWaiverContent(document.content);
  if (!parsed.success && document.content !== null) {
    throw new DocumentOperationError("validation", "Invalid document content");
  }
  const content = parsed.success
    ? interpolateWaiverContent(parsed.data, await contractVars(orgId, document, options))
    : null;
  return { html: renderContractBody(document.name, content, org) };
}

/** The org fields a rendered contract shows: its name and its `contractTemplate` branding. */
interface ContractOrg {
  name: string;
  settings: unknown;
}

function loadContractOrg(orgId: string): Promise<ContractOrg | undefined> {
  return dbAdmin.query.organizations.findFirst({
    columns: { name: true, settings: true },
    where: eq(organizations.id, orgId),
  });
}

const contractBranding = z.object({
  contractTemplate: z
    .object({
      campName: z.string().optional(),
      legalEntity: z.string().optional(),
      logoUrl: z.string().nullable().optional(),
      addressLines: z.array(z.string()).optional(),
      footerText: z.string().nullable().optional(),
    })
    .optional(),
});

function renderContractBody(documentName: string, content: WaiverContent | null, org: ContractOrg | undefined) {
  const settings = contractBranding.safeParse(org?.settings);
  const branding = settings.success ? settings.data.contractTemplate : undefined;
  const sections = content ? contractSectionsFromContent(content) : [];
  return renderContractHtml({
    documentName,
    sections: sections.map((section) => ({ ...section, id: section.id ?? randomUUID() })),
    template: {
      campName: branding?.campName ?? org?.name ?? "Camp",
      legalEntity: branding?.legalEntity ?? org?.name ?? "Camp",
      addressLines: branding?.addressLines ?? [],
      footerText: branding?.footerText ?? null,
      logoUrl: branding?.logoUrl ?? null,
    },
  });
}

/**
 * A body already loaded with its row, rendered with an org and placeholder values the caller read
 * once for the whole page, so a page of many bodies costs no query per body.
 */
function renderLoadedContract(
  document: { name: string; content: unknown },
  org: ContractOrg | undefined,
  vars: WaiverVars,
): string {
  if (typeof document.content === "string") return interpolateWaiverString(document.content, vars);
  const parsed = parseWaiverContent(document.content);
  if (!parsed.success) throw new DocumentOperationError("validation", "Invalid document content");
  return renderContractBody(document.name, interpolateWaiverContent(parsed.data, vars), org);
}

/**
 * Member signatures per document for one event (ADR-132): signatures attributed to that event plus
 * legacy unattributed ones, as the member page reads them. A signature for another event of a
 * shared document is not counted. Each member counts once.
 */
export async function countEventDocumentSignatures(orgId: string, eventId: string, documentIds: string[]) {
  if (documentIds.length === 0) return [];
  return dbAdmin
    .select({ documentId: documentSignatures.documentId, count: countDistinct(documentSignatures.userId) })
    .from(documentSignatures)
    .where(
      and(
        eq(documentSignatures.orgId, orgId),
        isNotNull(documentSignatures.userId),
        inArray(documentSignatures.documentId, documentIds),
        or(eq(documentSignatures.eventId, eventId), isNull(documentSignatures.eventId)),
      ),
    )
    .groupBy(documentSignatures.documentId);
}

/** A member (`admin: false`) reads only an active published file of an event they may read. */
export async function sourceDocumentDownloadUrl(
  input: { orgId: string; filePath: string; download?: boolean } & (
    | { admin: true }
    | { admin: false; profileId: string }
  ),
) {
  const row = await dbAdmin.query.documents.findFirst({
    where: and(
      eq(documents.orgId, input.orgId),
      eq(documents.filePath, input.filePath),
      input.admin
        ? undefined
        : and(
            isNotNull(documents.publishedAt),
            eq(documents.isActive, true),
            or(
              documentReadableByMember(input.orgId, input.profileId),
              pastResourceReadableByMember(input.orgId, input.profileId),
            ),
          ),
    ),
  });
  if (!row) throw new DocumentOperationError("not_found", "Document not found");
  return { url: await getSignedDownloadUrl("documents", input.filePath, 3600, { download: input.download }) };
}

/**
 * Neither the signature's event nor its document's event is a draft. Drafts are admin-only (ADR-128),
 * so a member's signature for one is the unknown id's "Signature not found" (playa-0i3qp.11.138). The
 * subquery uses SQL aliases, as `documentReadableByMember` does, because the relational query builder
 * re-aliases every column object in `where` to the root table; only the root's own columns are objects.
 */
function signatureEventsNotDraft(orgId: string) {
  return sql`not exists(select 1 from ${events} as sig_ev where sig_ev.org_id = ${orgId} and sig_ev.status = 'draft' and (sig_ev.id = ${documentSignatures.eventId} or sig_ev.id = (select sig_doc.event_id from ${documents} as sig_doc where sig_doc.id = ${documentSignatures.documentId} and sig_doc.org_id = ${orgId})))`;
}

export async function signatureDownloadUrl(input: { orgId: string; id: string; profileId: string; admin: boolean }) {
  const signature = await dbAdmin.query.documentSignatures.findFirst({
    where: and(
      eq(documentSignatures.id, input.id),
      eq(documentSignatures.orgId, input.orgId),
      input.admin
        ? undefined
        : and(eq(documentSignatures.userId, input.profileId), signatureEventsNotDraft(input.orgId)),
    ),
  });
  if (!signature) throw new DocumentOperationError("not_found", "Signature not found");
  const document = await dbAdmin.query.documents.findFirst({
    where: and(eq(documents.id, signature.documentId), eq(documents.orgId, input.orgId)),
  });
  if (!document) throw new DocumentOperationError("not_found", "Document not found");
  const path = signature.signedPdfPath ?? signature.signatureImagePath;
  if (!path) throw new DocumentOperationError("validation", "No downloadable file for this signature");
  const base =
    `${document.name} - ${signature.signerName || "Member"}`.replace(/[^a-zA-Z0-9 _-]/g, "").trim() || "Signature";
  return {
    url: await getSignedDownloadUrl(signature.signedPdfPath ? "signed-pdfs" : "signature-images", path),
    fileName: `${base}.${signature.signedPdfPath ? "pdf" : "png"}`,
  };
}

async function cleanup(bucket: string, path: string | null) {
  if (!path) return;
  await deleteFile(bucket, path).catch((error) =>
    logError(error, { action: "documents.storageCleanup", extra: { bucket, path } }),
  );
}
export async function deleteDocumentSignature(orgId: string, id: string) {
  const [signature] = await dbAdmin
    .delete(documentSignatures)
    .where(and(eq(documentSignatures.id, id), eq(documentSignatures.orgId, orgId)))
    .returning();
  if (!signature) throw new DocumentOperationError("not_found", "Signature not found");
  await Promise.all([
    cleanup("signed-pdfs", signature.signedPdfPath),
    cleanup("signature-images", signature.signatureImagePath),
  ]);
  return { id, deleted: true as const };
}
export async function deleteDocumentWithStorage(orgId: string, id: string) {
  const document = await dbAdmin.query.documents.findFirst({
    where: and(eq(documents.id, id), eq(documents.orgId, orgId)),
  });
  if (!document) return false;
  const signatures = await dbAdmin.query.documentSignatures.findMany({
    where: and(eq(documentSignatures.documentId, id), eq(documentSignatures.orgId, orgId)),
  });
  if (!(await deleteDocumentRows(id, orgId))) return false;
  await cleanup("documents", document.filePath);
  await Promise.all(
    signatures.flatMap((signature) => [
      cleanup("signed-pdfs", signature.signedPdfPath),
      cleanup("signature-images", signature.signatureImagePath),
    ]),
  );
  return true;
}

/**
 * Event attribution a member page may show: none (unscoped, `event_id IS NULL`) plus `allowed`.
 * `undefined` leaves attribution unrestricted (an admin's annual read).
 */
function documentEventVisibility(allowed: string[] | undefined) {
  if (allowed === undefined) return undefined;
  return allowed.length > 0
    ? or(isNull(documents.eventId), inArray(documents.eventId, allowed))
    : isNull(documents.eventId);
}

type SignatureMatch = { signatureId: string | null; signedAt: string | null; signatureEventId: string | null };

/**
 * One signature per document. Separate events may each hold a signature for a shared document, so
 * the selected event's own signature wins, then a legacy unscoped one (ADR-132). Signatures of equal
 * rank (an annual read over several events' signatures) keep the first row, and the caller orders
 * rows newest signature first, so the pick does not depend on join order.
 */
function pickSignatures<T extends SignatureMatch & { document: { id: string } }>(rows: T[], eventId?: string) {
  const rank = (row: T) => (!row.signatureId ? 0 : row.signatureEventId === (eventId ?? null) ? 2 : 1);
  const byDocument = new Map<string, T>();
  for (const row of rows) {
    const existing = byDocument.get(row.document.id);
    if (!existing || rank(row) > rank(existing)) byDocument.set(row.document.id, row);
  }
  return [...byDocument.values()];
}

/**
 * Member documents for a camp year or, with `eventId`, for one canonical event (ADR-132). The event
 * path lists that event's documents plus the year's unscoped (`event_id IS NULL`) ones: legacy and
 * shared documents no backfill attributed to an event. Another event's documents never match, so
 * two same-year events never mix. Past resources follow `listMemberPastResources`: earlier annual
 * resources, and those of earlier published or archived events the member took part in
 * (playa-0i3qp.11.2.68). The caller checks the member may read the event. `readableEventIds` (a
 * non-admin member's visible events) keeps an annual read from showing current documents of events
 * the member does not take part in.
 */
export async function memberDocumentPage(
  orgId: string,
  profileId: string,
  year: number,
  eventId?: string,
  options: { readableEventIds?: string[] } = {},
) {
  const visibility = documentEventVisibility(eventId === undefined ? options.readableEventIds : [eventId]);
  const [profile, currentRows, past] = await Promise.all([
    dbAdmin.query.profiles.findFirst({ where: and(eq(profiles.orgId, orgId), eq(profiles.id, profileId)) }),
    dbAdmin
      .select({
        document: documents,
        signatureId: documentSignatures.id,
        signedAt: documentSignatures.signedAt,
        signatureEventId: documentSignatures.eventId,
      })
      .from(documents)
      .leftJoin(
        documentSignatures,
        and(
          eq(documentSignatures.documentId, documents.id),
          eq(documentSignatures.orgId, orgId),
          eq(documentSignatures.userId, profileId),
          eventId === undefined
            ? undefined
            : or(eq(documentSignatures.eventId, eventId), isNull(documentSignatures.eventId)),
        ),
      )
      .where(
        and(
          eq(documents.orgId, orgId),
          eventId === undefined
            ? and(eq(documents.year, year), visibility)
            : or(eq(documents.eventId, eventId), and(isNull(documents.eventId), eq(documents.year, year))),
          eq(documents.isActive, true),
          isNotNull(documents.publishedAt),
        ),
      )
      // Newest signature first: `pickSignatures` keeps the first of equally ranked signatures.
      .orderBy(desc(documents.documentType), sql`${documentSignatures.signedAt} desc nulls last`),
    listMemberPastResources(orgId, profileId, { year, currentEventId: eventId ?? null }),
  ]);
  const current = pickSignatures(currentRows, eventId);
  if (!profile) throw new DocumentOperationError("not_found", "Member not found");
  // Bodies render from the rows above, with the org read once for the page.
  const hasBody = past.some((row) => row.content) || current.some(({ document: doc }) => doc.content);
  const org = hasBody ? await loadContractOrg(orgId) : undefined;
  const pastYearGroups = groupPastResources(past).map((group) => ({
    year: group.year,
    documents: group.documents.map(({ id, name, description, filePath, externalUrl, content, eventId, eventName }) => ({
      id,
      name,
      description,
      filePath,
      externalUrl,
      // A content-only resource is read through its rendered body, as a current one is.
      // {{eventYear}} is the group's placement year, as in the portal's past-resource preview.
      htmlContent: content ? renderLoadedContract({ name, content }, org, waiverVarsFor(org?.name, group.year)) : null,
      eventId,
      eventName,
    })),
  }));
  return {
    defaultLegalName: [profile.firstName, profile.lastName].filter(Boolean).join(" "),
    documents: await Promise.all(
      current.map(async ({ document: doc, signatureId, signedAt }) => ({
        id: doc.id,
        name: doc.name,
        description: doc.description,
        documentType: doc.documentType,
        deadline: doc.deadline,
        filePath: doc.filePath,
        externalUrl: doc.externalUrl,
        htmlContent: doc.content
          ? renderLoadedContract(doc, org, waiverVarsFor(org?.name, (await documentWaiverScope(orgId, doc)).year))
          : null,
        signatureId,
        isSigned: Boolean(signatureId),
        signedAt,
      })),
    ),
    pastYearGroups,
  };
}
