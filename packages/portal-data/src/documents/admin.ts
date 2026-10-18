import { deleteDocument as deleteDocumentRows } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { documentSignatures, documents, organizations, profiles } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { createSignedUploadUrl, deleteFile, getSignedDownloadUrl } from "@playa-os/portal-infra/storage/client";
import { and, desc, eq, isNotNull, lt } from "drizzle-orm";
import { z } from "zod";

import { interpolateWaiverContent, interpolateWaiverString } from "../waivers/interpolate";
import { parseWaiverContent, type WaiverContent } from "../waivers/types";
import { getWaiverVars } from "../waivers/vars";
import { renderContractHtml } from "./contract-template";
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

export async function renderDocumentContract(orgId: string, id: string) {
  const document = await dbAdmin.query.documents.findFirst({
    where: and(eq(documents.id, id), eq(documents.orgId, orgId)),
  });
  if (!document) throw new DocumentOperationError("not_found", "Document not found");
  if (typeof document.content === "string") {
    return { html: interpolateWaiverString(document.content, await getWaiverVars(orgId, document.year ?? undefined)) };
  }
  const org = await dbAdmin.query.organizations.findFirst({ where: eq(organizations.id, orgId) });
  const settings = z
    .object({
      contractTemplate: z
        .object({
          campName: z.string().optional(),
          legalEntity: z.string().optional(),
          logoUrl: z.string().nullable().optional(),
          addressLines: z.array(z.string()).optional(),
          footerText: z.string().nullable().optional(),
        })
        .optional(),
    })
    .safeParse(org?.settings);
  const branding = settings.success ? settings.data.contractTemplate : undefined;
  const parsed = parseWaiverContent(document.content);
  if (!parsed.success && document.content !== null) {
    throw new DocumentOperationError("validation", "Invalid document content");
  }
  const sections = parsed.success
    ? contractSectionsFromContent(
        interpolateWaiverContent(parsed.data, await getWaiverVars(orgId, document.year ?? undefined)),
      )
    : [];
  return {
    html: renderContractHtml({
      documentName: document.name,
      sections: sections.map((section) => ({
        ...section,
        id: section.id ?? randomUUID(),
      })),
      template: {
        campName: branding?.campName ?? org?.name ?? "Camp",
        legalEntity: branding?.legalEntity ?? org?.name ?? "Camp",
        addressLines: branding?.addressLines ?? [],
        footerText: branding?.footerText ?? null,
        logoUrl: branding?.logoUrl ?? null,
      },
    }),
  };
}

export async function sourceDocumentDownloadUrl(input: {
  orgId: string;
  filePath: string;
  admin: boolean;
  download?: boolean;
}) {
  const row = await dbAdmin.query.documents.findFirst({
    where: and(
      eq(documents.orgId, input.orgId),
      eq(documents.filePath, input.filePath),
      input.admin ? undefined : and(isNotNull(documents.publishedAt), eq(documents.isActive, true)),
    ),
  });
  if (!row) throw new DocumentOperationError("not_found", "Document not found");
  return { url: await getSignedDownloadUrl("documents", input.filePath, 3600, { download: input.download }) };
}

export async function signatureDownloadUrl(input: { orgId: string; id: string; profileId: string; admin: boolean }) {
  const signature = await dbAdmin.query.documentSignatures.findFirst({
    where: and(
      eq(documentSignatures.id, input.id),
      eq(documentSignatures.orgId, input.orgId),
      input.admin ? undefined : eq(documentSignatures.userId, input.profileId),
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

export async function memberDocumentPage(orgId: string, profileId: string, year: number) {
  const [profile, current, past] = await Promise.all([
    dbAdmin.query.profiles.findFirst({ where: and(eq(profiles.orgId, orgId), eq(profiles.id, profileId)) }),
    dbAdmin
      .select({ document: documents, signatureId: documentSignatures.id, signedAt: documentSignatures.signedAt })
      .from(documents)
      .leftJoin(
        documentSignatures,
        and(
          eq(documentSignatures.documentId, documents.id),
          eq(documentSignatures.orgId, orgId),
          eq(documentSignatures.userId, profileId),
        ),
      )
      .where(
        and(
          eq(documents.orgId, orgId),
          eq(documents.year, year),
          eq(documents.isActive, true),
          isNotNull(documents.publishedAt),
        ),
      )
      .orderBy(desc(documents.documentType)),
    dbAdmin.query.documents.findMany({
      where: and(
        eq(documents.orgId, orgId),
        lt(documents.year, year),
        eq(documents.documentType, "resource"),
        eq(documents.isActive, true),
        isNotNull(documents.publishedAt),
      ),
      orderBy: [desc(documents.year)],
    }),
  ]);
  if (!profile) throw new DocumentOperationError("not_found", "Member not found");
  const pastYearGroups: {
    year: number;
    documents: {
      id: string;
      name: string;
      description: string | null;
      filePath: string | null;
      externalUrl: string | null;
    }[];
  }[] = [];
  for (const doc of past) {
    let group = pastYearGroups.find((entry) => entry.year === doc.year);
    if (!group) {
      group = { year: doc.year, documents: [] };
      pastYearGroups.push(group);
    }
    group.documents.push({
      id: doc.id,
      name: doc.name,
      description: doc.description,
      filePath: doc.filePath,
      externalUrl: doc.externalUrl,
    });
  }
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
        htmlContent: doc.content ? (await renderDocumentContract(orgId, doc.id)).html : null,
        signatureId,
        isSigned: Boolean(signatureId),
        signedAt,
      })),
    ),
    pastYearGroups,
  };
}
