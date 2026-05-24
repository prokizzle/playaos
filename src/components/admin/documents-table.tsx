"use client";

import { useState } from "react";

import Link from "next/link";

import { isSignableDocumentType } from "@playa-os/portal-data/documents/document-types";
import { Eye, Pencil } from "lucide-react";

import { DocumentViewerDialog } from "@/components/documents/document-viewer-dialog";

export interface DocumentsTableActions {
  delete: (id: string) => Promise<{ error?: string; success?: boolean }>;
  toggleActive: (id: string, isActive: boolean) => Promise<{ error?: string; success?: boolean }>;
  getDownloadUrl: (filePath: string) => Promise<{ url?: string; error?: string }>;
}

interface Document {
  id: string;
  name: string;
  description: string | null;
  document_type: string;
  deadline: string | null;
  is_active: boolean;
  file_path: string | null;
  signed_count: number;
  total_members: number;
  requires_esignature?: boolean;
}

interface DocumentsTableProps {
  documents: Document[];
  actions: DocumentsTableActions;
}

export function DocumentsTable({ documents, actions }: DocumentsTableProps) {
  const [loading, setLoading] = useState<string | null>(null);
  const [viewingDoc, setViewingDoc] = useState<Document | null>(null);

  async function handleToggle(id: string, isActive: boolean) {
    setLoading(id);
    await actions.toggleActive(id, isActive);
    setLoading(null);
  }

  async function handleDelete(id: string) {
    if (!confirm("Delete this document? This cannot be undone.")) return;
    setLoading(id);
    await actions.delete(id);
    setLoading(null);
  }

  return (
    <div className="overflow-x-auto">
      <table className="table">
        <thead>
          <tr>
            <th>Document</th>
            <th>Type</th>
            <th>Deadline</th>
            <th>Signatures</th>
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
                    {!doc.file_path && <p className="text-warning text-xs">No file attached</p>}
                  </div>
                </td>
                <td>
                  <div className="flex flex-col gap-1">
                    <span
                      className={`badge ${isSignableDocumentType(doc.document_type) ? "badge-primary" : "badge-outline"}`}
                    >
                      {isSignableDocumentType(doc.document_type) ? "Signature Required" : "Resource"}
                    </span>
                    {doc.requires_esignature && <span className="badge badge-secondary badge-sm">E-Signature</span>}
                  </div>
                </td>
                <td>{doc.deadline ? new Date(doc.deadline).toLocaleDateString() : "-"}</td>
                <td>
                  {isSignableDocumentType(doc.document_type) ? (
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
                      className="btn btn-outline btn-sm"
                      aria-label="Edit document"
                    >
                      <Pencil className="h-4 w-4" />
                    </Link>
                    {doc.file_path && (
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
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

      {viewingDoc?.file_path && (
        <DocumentViewerDialog
          filePath={viewingDoc.file_path}
          fileName={viewingDoc.name}
          open={!!viewingDoc}
          onOpenChange={(open) => !open && setViewingDoc(null)}
          getDownloadUrl={actions.getDownloadUrl}
        />
      )}
    </div>
  );
}
