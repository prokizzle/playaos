import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { ArrowLeft } from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { logError } from "@/lib/errors/logger";
import { getPlayaos } from "@/lib/playaos";
import { globalBackend } from "@/lib/playaos/flag";
import { requirePlayaosAdmin } from "@/lib/playaos/request";
import { getMemberToken } from "@/lib/playaos/token";
import { createServiceClient } from "@/lib/supabase/server";

import {
  deleteDocument,
  deleteSignature,
  getDocumentById,
  getDocumentSections,
  getRenderedContract,
  getSignatureDownloadUrl,
  saveDocumentSections,
  updateDocumentMetadata,
} from "../actions";
import type { DocumentDetailActions, PendingMember, SignatureForTab } from "./document-detail-tabs";
import { DocumentDetailTabs } from "./document-detail-tabs";

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function DocumentDetailPage({ params }: PageProps) {
  const { id } = await params;
  const result = await getDocumentById(id);

  if (!result.success) {
    notFound();
  }

  const document = result.data.document;

  if (!document?.id || !document.name) {
    notFound();
  }

  const memberToken = await getMemberToken();
  if (!memberToken) redirect("/login");
  const playaos = getPlayaos(memberToken);

  const [sectionsResult, signaturesData, activeMembers, configData] = await Promise.all([
    getDocumentSections(id),
    playaos.documents.listSignatures({ documentId: id }),
    playaos.documents.listActiveMembers(),
    globalBackend() === "playaos"
      ? (await requirePlayaosAdmin()).campSettings.admin().then(({ contract }) => ({
          data: {
            camp_name: contract.campName,
            legal_entity: contract.legalEntity,
            logo_path: contract.logoUrl,
            address_lines: contract.addressLines,
            contract_footer_text: contract.footerText,
          },
          error: null,
        }))
      : createServiceClient()
          .from("app_config")
          .select("camp_name, legal_entity, logo_path, address_lines, contract_footer_text")
          .eq("id", "default")
          .single(),
  ]);

  if (!sectionsResult.success) {
    logError(new Error(sectionsResult.error), {
      action: "DocumentDetailPage.loadSections",
      extra: { documentId: id },
    });
  }
  const sections = sectionsResult.success ? sectionsResult.data : [];

  if (configData.error) {
    logError(configData.error, { action: "DocumentDetailPage.loadConfig", extra: { documentId: id } });
  }

  const signatures: SignatureForTab[] = signaturesData.map((sig) => {
    return {
      id: sig.id,
      memberName: sig.member_name ?? "Unknown",
      memberEmail: sig.member_email ?? "",
      signedAt: sig.signed_at ?? "",
      signedPdfPath: sig.signed_pdf_path,
      signatureImagePath: sig.signature_image_path,
      legalName: sig.legal_name,
    };
  });

  const signedUserIds = new Set(signaturesData.map((sig) => sig.user_id));

  const pendingMembers: PendingMember[] = activeMembers
    .filter((member) => !signedUserIds.has(member.id))
    .map((member) => ({
      id: member.id,
      name: member.name ?? "Unknown",
      email: member.email ?? "",
    }));

  const template = {
    campName: configData.data?.camp_name || "Waffles & House",
    legalEntity: configData.data?.legal_entity || "Waffles & House LLC",
    logoUrl: configData.data?.logo_path || null,
    addressLines: configData.data?.address_lines || [],
    footerText: configData.data?.contract_footer_text || null,
  };

  const actions: DocumentDetailActions = {
    updateMetadata: async (data) => {
      "use server";
      return updateDocumentMetadata(id, {
        name: data.name,
        description: data.description,
        document_type: data.document_type as "required" | "resource" | "bike_waiver",
        deadline: data.deadline,
        is_active: data.isActive,
      });
    },
    saveSections: saveDocumentSections.bind(null, id),
    getRenderedContract: async () => {
      "use server";
      const renderResult = await getRenderedContract(id);
      if (!renderResult.success) {
        return renderResult;
      }
      return { success: true as const, data: renderResult.data.html };
    },
    deleteDocument: async () => {
      "use server";
      const deleteResult = await deleteDocument(id);
      if (deleteResult.success) {
        redirect("/admin/documents");
      }
      return deleteResult;
    },
    deleteSignature,
    getSignatureDownloadUrl: async (signatureId: string) => {
      "use server";
      const downloadResult = await getSignatureDownloadUrl(signatureId);
      if (!downloadResult.success) {
        return downloadResult;
      }
      return { success: true as const, data: downloadResult.data.url };
    },
  };

  const signedCount = signatures.length;
  const totalMembers = signedCount + pendingMembers.length;

  const typeLabel =
    document.document_type === "required"
      ? "Required"
      : document.document_type === "bike_waiver"
        ? "Bike Waiver"
        : "Resource";
  const statusLabel = document.is_active ? "Active" : "Inactive";
  const subtitle = `${typeLabel} · ${statusLabel} · ${document.year}`;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Link href="/admin/documents" className="btn btn-ghost btn-sm">
          <ArrowLeft className="h-4 w-4" />
          Back to Documents
        </Link>
      </div>

      <PageHeader title={document.name} subtitle={subtitle} />

      <DocumentDetailTabs
        document={document}
        sections={sections}
        template={template}
        signedCount={signedCount}
        totalMembers={totalMembers}
        signatures={signatures}
        pendingMembers={pendingMembers}
        actions={actions}
      />
    </div>
  );
}
