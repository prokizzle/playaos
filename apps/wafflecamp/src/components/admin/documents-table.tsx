"use client";

import { useState } from "react";

import Link from "next/link";

import { Eye, Pencil } from "lucide-react";

import { DocumentViewerDialog } from "@/components/documents/document-viewer-dialog";
import type { Result } from "@/lib/errors/result";

export interface DocumentsTableActions {
  delete: (id: string) => Promise<Result<void>>;
  toggleActive: (id: string, isActive: boolean) => Promise<Result<void>>;
  getDownloadUrl: (filePath: string) => Promise<Result<{ url: string }>>;
}

interface Document {
  id: string;
  name: string;
  description: string | null;
  document_type: string;
  deadline: string | null;
  is_active: boolean;
  file_path: string | null;
  html_content: string | null;
  signed_count: number;
  total_members: number;
}

interface DocumentsTableProps {
  documents: Document[];
  actions: DocumentsTableActions;
}

export function DocumentsTable({ documents, actions }: DocumentsTableProps) {
  const [loading, setLoading] = useState<string | null>(null);
  const [viewingDoc, setViewingDoc] = useState<Document | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleToggle(id: string, isActive: boolean) {
    setLoading(id);
    setError(null);
    const result = await actions.toggleActive(id, isActive);
    if (!result.success) {
      setError(result.error);
    }
    setLoading(null);
  }

  async function handleDelete(id: string) {
    if (!confirm("Delete this document? This cannot be undone.")) return;
    setLoading(id);
    setError(null);
    const result = await actions.delete(id);
    if (!result.success) {
      setError(result.error);
    }
    setLoading(null);
  }

  return (
    <div className="overflow-x-auto">
      {error && (
        <div className="alert alert-error mb-4 text-sm">
          <span>{error}</span>
        </div>
      )}

      <table className="table">
        <thead>
          <tr>
            <th>Document</th>
            <th className="hidden sm:table-cell">Type</th>
            <th className="hidden sm:table-cell">Deadline</th>
            <th className="hidden md:table-cell">Signatures</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {documents.map((doc) => {
            const signedPercent = doc.total_members > 0 ? (doc.signed_count / doc.total_members) * 100 : 0;

            return (
              <tr key={doc.id}>
                <td>
                  <div>
                    <Link href={`/admin/documents/${doc.id}`} className="font-medium hover:underline">
                      {doc.name}
                    </Link>
                    {!doc.file_path && !doc.html_content && <p className="text-warning text-xs">No file attached</p>}
                    {/* Mobile-only: show type + deadline inline */}
                    <div className="mt-1 flex flex-wrap gap-1 sm:hidden">
                      <span
                        className={`badge badge-xs ${doc.document_type === "required" ? "badge-primary" : "badge-outline"}`}
                      >
                        {doc.document_type === "required" ? "Required" : "Resource"}
                      </span>
                      {doc.html_content && <span className="badge badge-accent badge-xs">HTML</span>}
                      {doc.deadline && (
                        <span className="text-base-content/60 text-xs">
                          Due {new Date(doc.deadline).toLocaleDateString()}
                        </span>
                      )}
                    </div>
                  </div>
                </td>
                <td className="hidden sm:table-cell">
                  <div className="flex flex-col gap-1">
                    <span className={`badge ${doc.document_type === "required" ? "badge-primary" : "badge-outline"}`}>
                      {doc.document_type === "required" ? "Signature Required" : "Resource"}
                    </span>
                    {doc.html_content && <span className="badge badge-accent badge-sm">HTML Contract</span>}
                  </div>
                </td>
                <td className="hidden sm:table-cell">
                  {doc.deadline ? new Date(doc.deadline).toLocaleDateString() : "-"}
                </td>
                <td className="hidden md:table-cell">
                  {doc.document_type === "required" ? (
                    <div className="w-32 space-y-1">
                      <progress className="progress progress-primary h-2 w-full" value={signedPercent} max="100" />
                      <p className="text-base-content/60 text-xs">
                        {doc.signed_count}/{doc.total_members}
                      </p>
                    </div>
                  ) : (
                    "-"
                  )}
                </td>
                <td>
                  <span className={`badge ${doc.is_active ? "badge-primary" : "badge-secondary"}`}>
                    {doc.is_active ? "Active" : "Inactive"}
                  </span>
                </td>
                <td>
                  <div className="flex gap-2">
                    <Link
                      href={`/admin/documents/${doc.id}`}
                      className="btn btn-ghost btn-sm btn-square"
                      aria-label="Edit document"
                    >
                      <Pencil className="h-4 w-4" />
                    </Link>
                    {(doc.file_path || doc.html_content?.trim()) && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm btn-square"
                        onClick={() => setViewingDoc(doc)}
                        aria-label="Preview document"
                      >
                        <Eye className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => handleToggle(doc.id, !doc.is_active)}
                      disabled={loading === doc.id}
                    >
                      {doc.is_active ? "Deactivate" : "Activate"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-error btn-sm"
                      onClick={() => handleDelete(doc.id)}
                      disabled={loading === doc.id}
                    >
                      Delete
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {viewingDoc && (viewingDoc.file_path || viewingDoc.html_content?.trim()) && (
        <DocumentViewerDialog
          filePath={viewingDoc.file_path}
          htmlContent={viewingDoc.html_content}
          fileName={viewingDoc.name}
          open={!!viewingDoc}
          onOpenChange={(open) => !open && setViewingDoc(null)}
          getDownloadUrl={actions.getDownloadUrl}
        />
      )}
    </div>
  );
}
