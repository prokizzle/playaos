import { Button } from "@playaos/ui-kit";
import { CheckCircle, Eye, FileText } from "lucide-react";

import { DocumentIcon } from "./document-icon";
import { selectUnsignedRequired } from "./document-selectors";
import type { Document } from "./types";

interface RequiredDocumentsSectionProps {
  documents: Document[];
  onView: (doc: Document) => void;
  onPreview: (doc: Document) => void;
  onSign: (doc: Document) => void;
}

export function RequiredDocumentsSection({ documents, onView, onPreview, onSign }: RequiredDocumentsSectionProps) {
  const unsignedRequired = selectUnsignedRequired(documents);

  return (
    <div>
      <h2 className="mb-4 font-semibold text-lg">Required Documents</h2>

      {unsignedRequired.length > 0 && (
        <div className="mb-4 rounded-lg border border-yellow-200 bg-yellow-50 p-4 dark:border-yellow-800 dark:bg-yellow-900/20">
          <p className="font-medium text-sm">You have {unsignedRequired.length} document(s) pending signature.</p>
        </div>
      )}

      {documents.length === 0 ? (
        <div className="rounded-lg border border-base-300 border-dashed p-8 text-center">
          <FileText className="mx-auto mb-2 h-8 w-8 text-base-content/30" />
          <p className="text-base-content/50 text-sm">Required documents for this year are coming soon.</p>
        </div>
      ) : (
        <div className="grid gap-4">
          {documents.map((doc) => (
            <div key={doc.id} className="card bg-base-100 shadow-sm">
              <div className="card-body flex-row items-center justify-between p-4">
                <div className="flex items-center gap-4">
                  {doc.is_signed ? (
                    <CheckCircle className="h-8 w-8 text-success" />
                  ) : (
                    <DocumentIcon name={doc.name} className="h-8 w-8 text-base-content/60" />
                  )}
                  <div>
                    <p className="font-medium">{doc.name}</p>
                    {doc.description && <p className="text-base-content/60 text-sm">{doc.description}</p>}
                    {doc.deadline && (
                      <p className="text-base-content/60 text-xs">Due: {new Date(doc.deadline).toLocaleDateString()}</p>
                    )}
                    {!doc.is_signed && doc.sign_unavailable_reason && (
                      <p className="text-warning text-xs">{doc.sign_unavailable_reason}</p>
                    )}
                    {!doc.is_signed && !doc.sign_unavailable_reason && doc.prior_signed_at && (
                      <p className="text-base-content/60 text-xs">
                        Signed {new Date(doc.prior_signed_at).toLocaleDateString()}, not for this event. Sign it again
                        for this event.
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2">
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

                  {doc.is_signed ? (
                    doc.requires_esignature && doc.signed_pdf_path === null ? (
                      <span className="badge badge-warning" title="Your signed PDF is being generated">
                        Generating PDF...
                      </span>
                    ) : (
                      <span className="badge badge-primary">Signed</span>
                    )
                  ) : doc.sign_unavailable_reason ? null : (
                    <Button variant="primary" size="sm" onClick={() => onSign(doc)}>
                      {doc.prior_signed_at ? "Re-sign for this event" : "Sign Now"}
                    </Button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
