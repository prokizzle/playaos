import { Button } from "@playaos/ui-kit";
import { ChevronDown, Eye } from "lucide-react";

import { DocumentIcon } from "./document-icon";
import type { Document, PastYearGroup } from "./types";

interface PastYearGroupsSectionProps {
  groups: PastYearGroup[];
  open: boolean;
  onToggle: () => void;
  onView: (doc: Document) => void;
}

export function PastYearGroupsSection({ groups, open, onToggle, onView }: PastYearGroupsSectionProps) {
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
            <div className="grid gap-2">
              {group.documents.map((doc) => (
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
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          onView({
                            ...doc,
                            document_type: "resource",
                            deadline: null,
                            is_signed: false,
                            signed_at: null,
                          })
                        }
                      >
                        <Eye className="mr-1 h-4 w-4" />
                        View
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
    </div>
  );
}
