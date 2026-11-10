"use server";

import { readRequestAudit } from "@/lib/playaos/request-audit";
import { ApiClientError } from "@playaos/api-client";
import type { OnboardingActionResult } from "@playaos/ui";
import * as Sentry from "@sentry/nextjs";
import { z } from "zod";
import { getMemberSession } from "@/lib/playaos/session";
import {
  readMemberCampYear,
  MemberCampYearUnavailableError,
  type BrcMemberContext,
} from "@/lib/playaos/member-context";
import { readMemberDocuments } from "@/lib/playaos/member-documents";

class DocumentSelectionUnavailableError extends Error {
  constructor() {
    super("This agreement is no longer available to sign. Refresh documents before trying again.");
  }
}

async function withMemberDocuments<T>(
  operation: (ctx: BrcMemberContext) => Promise<T>,
): Promise<OnboardingActionResult<T>> {
  try {
    const ctx = await getMemberSession();
    if (!ctx) return { success: false, error: "Sign in again to access your documents." };
    return { success: true, data: await operation(ctx) };
  } catch (error) {
    if (error instanceof DocumentSelectionUnavailableError) return { success: false, error: error.message };
    if (error instanceof z.ZodError) return { success: false, error: "Check the document details and try again." };
    if (error instanceof MemberCampYearUnavailableError) {
      return { success: false, error: "Camp documents are currently unavailable. Please try again later." };
    }
    if (error instanceof ApiClientError && error.status >= 400 && error.status < 500) {
      return {
        success: false,
        error: "This document operation is unavailable. Refresh documents before trying again.",
      };
    }
    Sentry.captureException(error, { tags: { kind: "playaos", op: "member-documents" } });
    return { success: false, error: "Could not load or save documents. Please try again." };
  }
}
export async function loadDocuments() {
  return withMemberDocuments(async (ctx) => readMemberDocuments(ctx.client, await readMemberCampYear(ctx)));
}
export async function getDocumentSourceUrl(filePath: string) {
  return withMemberDocuments(async (ctx) => {
    const path = z.string().min(1).max(2048).parse(filePath);
    return ctx.client.documents.sourceDownloadUrl({ filePath: path });
  });
}
export async function getDocumentAttachmentUrl(filePath: string) {
  return withMemberDocuments(async (ctx) => {
    const path = z.string().min(1).max(2048).parse(filePath);
    return ctx.client.documents.sourceDownloadUrl({ filePath: path, download: true });
  });
}
export async function getSignedDocumentUrl(signatureId: string) {
  return withMemberDocuments(async (ctx) => {
    const id = z.string().uuid().parse(signatureId);
    return ctx.client.documents.signatureDownloadUrl(id);
  });
}
export async function signDocument(documentId: string, signatureDataUrl: string, legalName: string) {
  return withMemberDocuments(async (ctx) => {
    const input = z
      .object({
        documentId: z.string().uuid(),
        signatureDataUrl: z.string().startsWith("data:image/png;base64,").max(2_000_000),
        legalName: z.string().trim().min(1).max(200),
      })
      .parse({ documentId, signatureDataUrl, legalName });
    const year = await readMemberCampYear(ctx);
    const current = await readMemberDocuments(ctx.client, year);
    if (
      !current.documents.some(
        (document) => document.id === input.documentId && document.documentType === "required" && !document.isSigned,
      )
    )
      throw new DocumentSelectionUnavailableError();
    const signature = await ctx.client.documents.sign(input.documentId, {
      // Sign in the scope the page offered the document in (#2364 review); null is the annual read.
      ...(current.eventId ? { eventId: current.eventId } : {}),
      signature: { dataUrl: input.signatureDataUrl, type: "drawn", signerName: input.legalName },
      strict: true,
      audit: await readRequestAudit(),
    });
    return { signatureId: signature.id };
  });
}
