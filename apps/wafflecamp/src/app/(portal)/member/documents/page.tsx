import { redirect } from "next/navigation";

import { ApiClientError } from "@playaos/api-client";
import { ExternalLink } from "lucide-react";

import { ScopeReloadNotice, ShellScopeMatch } from "@/components/member/shell-scope";
import { getPlayaos } from "@/lib/playaos";
import { loadInSelectedScope } from "@/lib/playaos/member-page-scope";
import { getMemberToken } from "@/lib/playaos/token";

import { loadMemberDocumentPage } from "./actions";
import { DocumentHub } from "./document-hub";
import { toMemberDocumentPage } from "./document-page";

export default async function MemberDocumentsPage() {
  const token = await getMemberToken();
  if (!token) redirect("/login");
  const domains = getPlayaos(token);
  const member = await domains.session.getCurrentMember();
  if (!member) redirect("/login");
  // The shell's selected event (#2509 review round 5). Signing follows `page.eventId`, the event this
  // read resolved to, so it signs where the page showed. Without a selection, the API default.
  const loaded = await loadInSelectedScope(domains, async (scope) => {
    try {
      return await domains.documents.getMemberPage(new Date().getFullYear(), member.id, scope);
    } catch (error) {
      // The shell already read this event, so a 404 here is the documents route refusing an explicit
      // event the member does not take part in (#2509 review, trace C): say so inside the shell
      // rather than replacing it with a not-found page.
      if (scope && error instanceof ApiClientError && error.status === 404) return null;
      throw error;
    }
  });
  if (loaded.kind === "pick") return <ScopeReloadNotice />;
  const page = loaded.value === null ? null : toMemberDocumentPage(loaded.value);

  return (
    <ShellScopeMatch scope={loaded.scope}>
      <div className="container space-y-6 px-4 py-6 sm:px-6">
        <h1 className="font-bold text-2xl">Documents</h1>
        {page ? (
          <DocumentHub page={page} loadPage={loadMemberDocumentPage.bind(null, loaded.scope)} />
        ) : (
          <p role="status" className="alert">
            Documents are not available for this event.
          </p>
        )}

        {/* External Resources */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title">External Resources</h2>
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
          </div>
        </div>
      </div>
    </ShellScopeMatch>
  );
}
