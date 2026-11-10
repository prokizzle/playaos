import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { hasHtmlContent } from "@/lib/documents/contract-html";
import { loadMemberDocumentPage } from "@/lib/documents/member-document-page";
import { logError } from "@/lib/errors/logger";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { getPlayaos } from "@/lib/playaos/client";
import { globalBackend, resolveBackend } from "@/lib/playaos/flag";

/**
 * GET /api/member/documents
 * Returns active documents and the user's signature status for each.
 */
export async function GET(request: NextRequest) {
  const playaosAuth = globalBackend() === "playaos" ? await authenticatePlayaosApi(request, false) : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, supabase, error } = playaosAuth
    ? { user: playaosAuth.member, supabase: null, error: null }
    : await getAuthenticatedUser(request);

  if (error || !user || (!playaosAuth && !supabase)) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    if (resolveBackend("documents") === "playaos") {
      const page = await loadMemberDocumentPage(
        (playaosAuth?.domains ?? getPlayaos(request.headers.get("authorization")?.slice(7) ?? "")).documents,
        user.id,
      );
      const documents = [...page.requiredDocuments, ...page.resourceDocuments]
        .sort((a, b) => a.document_type.localeCompare(b.document_type) || a.name.localeCompare(b.name))
        .map((doc) => ({
          id: doc.id,
          title: doc.name,
          description: doc.description,
          type: doc.document_type === "required" ? "agreement" : "reference",
          status: doc.is_signed ? "signed" : "pending",
          filePath: doc.file_path,
          externalUrl: doc.external_url,
          url: doc.external_url || doc.file_path || null,
          htmlContent: doc.html_content,
          signedAt: doc.signed_at,
          dueDate: doc.deadline,
          isRequired: doc.document_type === "required",
        }));
      return apiSuccess({
        documents,
        unsignedCount: documents.filter((doc) => doc.isRequired && doc.status !== "signed").length,
        // The scope this list was read in (null on the annual path). A client signs with it.
        eventId: page.eventId,
      });
    }
    if (!supabase) return apiError("Unauthorized", 401);

    const currentYear = new Date().getFullYear();

    const { data: documents, error: docsError } = await supabase
      .from("documents")
      .select(
        `
        id,
        name,
        description,
        document_type,
        file_path,
        external_url,
        deadline,
        year,
        is_active,
        html_content,
        document_signatures(id, signed_at, user_id)
      `,
      )
      .eq("is_active", true)
      .eq("year", currentYear)
      .order("document_type", { ascending: true })
      .order("name", { ascending: true });

    if (docsError) {
      throw docsError;
    }

    // For docs without inline html_content, render from contract_sections
    const docsNeedingSections = (documents || []).filter((d) => !hasHtmlContent(d)).map((d) => d.id);
    const sectionsByDoc = new Map<string, string>();

    if (docsNeedingSections.length > 0) {
      const { data: sections } = await supabase
        .from("contract_sections")
        .select("document_id, title, body_html, sort_order")
        .in("document_id", docsNeedingSections)
        .order("sort_order", { ascending: true });

      for (const s of sections ?? []) {
        const existing = sectionsByDoc.get(s.document_id) ?? "";
        const sectionHtml =
          `<div style="margin-bottom:24px;">` +
          `<h2 style="font-size:18px;font-weight:700;color:#1a1a1a;margin:0 0 12px 0;padding-bottom:8px;border-bottom:1px solid #e5e5e5;">${s.title}</h2>` +
          `<div style="font-size:14px;line-height:1.7;color:#333;">${s.body_html}</div></div>`;
        sectionsByDoc.set(s.document_id, existing + sectionHtml);
      }
    }

    let unsignedCount = 0;

    const mapped = (documents || []).map((doc) => {
      const userSignature = doc.document_signatures?.find((sig: { user_id: string }) => sig.user_id === user.id);
      const isRequired = doc.document_type === "required";
      const htmlPreview = hasHtmlContent(doc) ? doc.html_content : (sectionsByDoc.get(doc.id) ?? null);

      if (isRequired && !userSignature) {
        unsignedCount++;
      }

      const externalUrl = doc.external_url;
      const filePath = doc.file_path;
      return {
        id: doc.id,
        title: doc.name,
        description: doc.description,
        type: isRequired ? "agreement" : "reference",
        status: userSignature ? "signed" : "pending",
        filePath,
        externalUrl,
        // Backward compatible with clients expecting `url` (prefer externalUrl / filePath).
        url: externalUrl || filePath || null,
        htmlContent: htmlPreview,
        signedAt: userSignature?.signed_at || null,
        dueDate: doc.deadline,
        isRequired,
      };
    });

    return apiSuccess({
      documents: mapped,
      unsignedCount,
      eventId: null,
    });
  } catch (error) {
    logError(error, { action: "member/documents" });
    return apiError("Failed to fetch documents", 500);
  }
}
