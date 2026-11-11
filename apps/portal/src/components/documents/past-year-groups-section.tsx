import { GENERAL_SECTION_LABEL, pastResourceSections } from "@playa-os/portal-data/documents/past-resource-groups";
import { Button } from "@playaos/ui-kit";
import { ChevronDown, ExternalLink, Eye } from "lucide-react";

import { DocumentIcon } from "./document-icon";
import type { Document, PastYearGroup } from "./types";

interface PastYearGroupsSectionProps {
  groups: PastYearGroup[];
  open: boolean;
  onToggle: () => void;
  onView: (doc: Document) => void;
  /** Opens a content-only resource read-only, rendered with its past year. */
  onPreview: (doc: Document) => void;
}

export function PastYearGroupsSection({ groups, open, onToggle, onView, onPreview }: PastYearGroupsSectionProps) {
  return (
    <div>
      <button
        type="button"
        className="mb-4 flex items-center gap-2 text-base-content/60 hover:text-base-content"
        onClick={onToggle}
      >
        <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-0" : "-rotate-90"}`} />
        <h2 className="font-semibold text-lg">Past Years</h2>
      </button>
      {open &&
        groups.map((group) => (
          <div key={group.year} className="mb-4">
            <h3 className="mb-2 font-medium text-base-content/50 text-sm">{group.year}</h3>
            {pastResourceSections(group.documents, (doc) => ({
              eventId: doc.event_id,
              eventName: doc.event_name,
            })).map((section, _, sections) => (
              <div key={section.eventId ?? ""} className={sections.length > 1 ? "mb-3" : undefined}>
                {sections.length > 1 && (
                  <h4 className="mb-1 text-base-content/50 text-xs">{section.eventName ?? GENERAL_SECTION_LABEL}</h4>
                )}
                <PastDocumentCards
                  documents={section.documents}
                  year={group.year}
                  onView={onView}
                  onPreview={onPreview}
                />
              </div>
            ))}
          </div>
        ))}
    </div>
  );
}

type PastDocument = PastYearGroup["documents"][number];

/** A link-only resource's URL when it is an absolute http(s) URL; anything else gets no link. */
export function externalResourceHref(url: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : null;
  } catch {
    return null;
  }
}

function PastDocumentCards({
  documents,
  year,
  onView,
  onPreview,
}: {
  documents: PastDocument[];
  year: number;
  onView: (doc: Document) => void;
  onPreview: (doc: Document) => void;
}) {
  // Read-only: a past resource is never signed. Its placeholders render in the year it is listed under.
  const asDocument = (doc: PastDocument): Document => ({
    ...doc,
    document_type: "resource",
    deadline: null,
    is_signed: false,
    signed_at: null,
    waiver_year: year,
  });
  return (
    <div className="grid gap-2">
      {documents.map((doc) => {
        const href = doc.file_path || doc.content ? null : externalResourceHref(doc.external_url);
        return (
          <div key={doc.id} className="card border border-base-200 bg-base-100/50">
            <div className="card-body flex-row items-center justify-between p-3">
              <div className="flex items-center gap-3">
                <DocumentIcon name={doc.name} className="h-6 w-6 text-base-content/40" />
                <div>
                  <p className="text-base-content/70 text-sm">{doc.name}</p>
                  {doc.description && <p className="text-base-content/40 text-xs">{doc.description}</p>}
                </div>
              </div>
              {doc.file_path && (
                <Button variant="ghost" size="sm" onClick={() => onView(asDocument(doc))}>
                  <Eye className="mr-1 h-4 w-4" />
                  View
                </Button>
              )}
              {doc.content && !doc.file_path && (
                <Button variant="ghost" size="sm" onClick={() => onPreview(asDocument(doc))}>
                  <Eye className="mr-1 h-4 w-4" />
                  View
                </Button>
              )}
              {href && (
                <a className="btn btn-ghost btn-sm" href={href} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="mr-1 h-4 w-4" />
                  Open
                </a>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
