import { Button } from "@playaos/ui-kit";
import { Eye, FileText } from "lucide-react";

import { DocumentIcon } from "./document-icon";
import type { Document } from "./types";

interface ResourceDocumentsSectionProps {
  documents: Document[];
  onView: (doc: Document) => void;
  onPreview: (doc: Document) => void;
}

export function ResourceDocumentsSection({ documents, onView, onPreview }: ResourceDocumentsSectionProps) {
  return (
    <div>
      <h2 className="mb-4 font-semibold text-lg">Resources</h2>
      {documents.length === 0 ? (
        <div className="rounded-lg border border-base-300 border-dashed p-8 text-center">
          <FileText className="mx-auto mb-2 h-8 w-8 text-base-content/30" />
          <p className="text-base-content/50 text-sm">
            Resources like the camp manual will be posted here when available.
          </p>
        </div>
      ) : (
        <div className="grid gap-4">
          {documents.map((doc) => (
            <div key={doc.id} className="card bg-base-100 shadow-sm">
              <div className="card-body flex-row items-center justify-between p-4">
                <div className="flex items-center gap-4">
                  <DocumentIcon name={doc.name} className="h-8 w-8 text-base-content/60" />
                  <div>
                    <p className="font-medium">{doc.name}</p>
                    {doc.description && <p className="text-base-content/60 text-sm">{doc.description}</p>}
                  </div>
                </div>

                {doc.file_path && (
                  <Button variant="outline" size="sm" onClick={() => onView(doc)}>
                    <Eye className="mr-1 h-4 w-4" />
                    View
                  </Button>
                )}

                {doc.content && !doc.file_path && (
                  <Button variant="outline" size="sm" onClick={() => onPreview(doc)}>
                    <Eye className="mr-1 h-4 w-4" />
                    View
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
