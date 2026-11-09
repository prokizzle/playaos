import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getWaiverVars } from "@playa-os/portal-data/waivers/vars";
import { Card } from "@playaos/ui-kit";
import { ExternalLink } from "lucide-react";

import { DocumentList, type DocumentListActions } from "@/components/documents/document-list";
import { MemberScopeUnavailable } from "@/components/member-scope-unavailable";
import { requireEventFeatureInScope } from "@/lib/event-features";
import { MEMBER_EVENT_OPTIONS } from "@/lib/request-event-context";
import { eventScopeToken, getRequestEventScope } from "@/lib/request-event-scope";
import { toResolvedReadScope } from "@/lib/resolved-read-scope";

import { getDocumentDownloadUrl, signDocument } from "./actions";
import { getMemberDocumentsData } from "./load-member-documents";

export default async function MemberDocumentsPage() {
  const { profileId, orgId, role } = await requireOrgContext();
  // ADR-132: the selected event (or the year's single event, or the annual year) scopes the list.
  const scope = await getRequestEventScope({ orgId, profileId, role }, "read_member_event", MEMBER_EVENT_OPTIONS);
  await requireEventFeatureInScope("DocumentManagement", orgId, scope.kind === "event" ? scope.event.id : null);

  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="container space-y-6 py-6">
        <h1 className="font-bold text-2xl">Documents</h1>
        <MemberScopeUnavailable scope={scope} action="/member/documents" />
      </div>
    );
  }

  const [{ requiredDocuments, resourceDocuments, pastYearGroups, signerName }, waiverVars] = await Promise.all([
    getMemberDocumentsData(orgId, profileId, scope),
    getWaiverVars(orgId, toResolvedReadScope(scope)),
  ]);

  // Actions passed to DocumentList. Signing binds the rendered scope (ADR-129), so a signature on an
  // event-less document goes to the event this page showed (playa-0i3qp.11.49).
  const documentActions: DocumentListActions = {
    getDownloadUrl: getDocumentDownloadUrl,
    sign: signDocument.bind(null, eventScopeToken(scope)),
  };

  // Keyed by scope: switching events remounts the signing forms, so no draft from one event survives into another.
  return (
    <div key={eventScopeToken(scope)} className="container space-y-6 py-6">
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
