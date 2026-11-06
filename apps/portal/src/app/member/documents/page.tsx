import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getWaiverVars } from "@playa-os/portal-data/waivers/vars";
import { Card } from "@playaos/ui-kit";
import { ExternalLink } from "lucide-react";

import { DocumentList, type DocumentListActions } from "@/components/documents/document-list";
import { requireEventFeature } from "@/lib/event-features";
import { getRequestEventContext } from "@/lib/request-event-context";

import { getDocumentDownloadUrl, signDocument } from "./actions";
import { getMemberDocumentsData } from "./load-member-documents";

export default async function MemberDocumentsPage() {
  const context = await requireOrgContext();
  await requireEventFeature("DocumentManagement", "member");
  const { profileId, orgId } = context;
  const selectedEvent = await getRequestEventContext(context, "read_member_event");

  const { requiredDocuments, resourceDocuments, pastYearGroups, signerName, year } = await getMemberDocumentsData(
    orgId,
    profileId,
    selectedEvent
      ? {
          id: selectedEvent.id,
          year: selectedEvent.startDate ? Number(selectedEvent.startDate.slice(0, 4)) : undefined,
        }
      : undefined,
  );
  const waiverVars = await getWaiverVars(orgId, year);

  // Actions passed to DocumentList
  const documentActions: DocumentListActions = {
    getDownloadUrl: getDocumentDownloadUrl,
    sign: signDocument,
  };

  return (
    <div className="container space-y-6 py-6">
      <h1 className="font-bold text-2xl">Documents</h1>
      <DocumentList
        requiredDocuments={requiredDocuments}
        resourceDocuments={resourceDocuments}
        pastYearGroups={pastYearGroups}
        signerName={signerName}
        vars={waiverVars}
        actions={documentActions}
      />

      {/* External Resources */}
      <Card title="External Resources">
        <div className="space-y-2">
          <a
            href="https://docs.google.com/spreadsheets/u/0/d/1t2KvCRFsTvoLiFeo9ewsCgPUFzfgo0Re3AgDq05AdlU/pub"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 text-primary hover:underline"
          >
            <ExternalLink className="h-4 w-4" />
            Burning Man Packing List
          </a>
        </div>
      </Card>
    </div>
  );
}
