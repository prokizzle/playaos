import Link from "next/link";

import { dbAdmin } from "@playa-os/db/client";
import { documentSignatures, documents, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { Button, Card } from "@playaos/ui-kit";
import { and, desc, eq } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";

import { requireEventFeature } from "@/lib/event-features";

import { deleteSignature } from "../actions";
import { SignaturesTable } from "./signatures-table";
export default async function AdminSignaturesPage() {
  const { orgId } = await requireAdminContext();
  await requireEventFeature("DocumentManagement", "admin");

  const signaturesData = await dbAdmin
    .select({
      id: documentSignatures.id,
      documentId: documentSignatures.documentId,
      signedAt: documentSignatures.signedAt,
      signedPdfPath: documentSignatures.signedPdfPath,
      documentName: documents.name,
      requiresEsignature: documents.requiresEsignature,
      profileName: profiles.name,
      profileEmail: profiles.email,
      profilePlayaName: profiles.playaName,
    })
    .from(documentSignatures)
    .leftJoin(documents, and(eq(documentSignatures.documentId, documents.id), eq(documents.orgId, orgId)))
    .leftJoin(profiles, and(eq(documentSignatures.userId, profiles.id), eq(profiles.orgId, orgId)))
    .where(eq(documentSignatures.orgId, orgId))
    .orderBy(desc(documentSignatures.signedAt));

  const transformedSignatures = signaturesData.map((sig) => ({
    id: sig.id,
    documentId: sig.documentId,
    documentName: sig.documentName || "Unknown Document",
    memberName: sig.profileName || sig.profilePlayaName || "Unknown",
    memberEmail: sig.profileEmail || "",
    signedAt: sig.signedAt ?? "",
    hasEsignature: sig.requiresEsignature ?? false,
    signedPdfPath: sig.signedPdfPath ?? null,
  }));

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Button asChild variant="ghost" size="sm">
          <Link href="/admin/documents">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <h1 className="font-bold text-2xl">Signed Documents</h1>
      </div>

      <p className="text-base-content/60 text-sm">
        All member signatures across documents. E-signature documents include a downloadable signed PDF.
      </p>

      <Card noPadding>
        <SignaturesTable signatures={transformedSignatures} actions={{ deleteSignature }} />
      </Card>
    </div>
  );
}
