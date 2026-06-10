"use client";

import { useState } from "react";

import Link from "next/link";

import { isSignableDocumentType } from "@playa-os/portal-data/documents/document-types";
import { Button } from "@playaos/ui-kit";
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
            <th className="hidden sm:table-cell">Type</th>
            <th className="hidden md:table-cell">Deadline</th>
            <th className="hidden lg:table-cell">Signatures</th>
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
                <td className="hidden sm:table-cell">
                  <div className="flex flex-col gap-1">
                    <span
                      className={`badge ${isSignableDocumentType(doc.document_type) ? "badge-primary" : "badge-outline"}`}
                    >
                      {isSignableDocumentType(doc.document_type) ? "Signature Required" : "Resource"}
                    </span>
                    {doc.requires_esignature && <span className="badge badge-secondary badge-sm">E-Signature</span>}
                  </div>
                </td>
                <td className="hidden md:table-cell">
                  {doc.deadline ? new Date(doc.deadline).toLocaleDateString() : "-"}
                </td>
                <td className="hidden lg:table-cell">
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
                    <Button asChild variant="outline" size="sm">
                      <Link href={`/admin/documents/${doc.id}`} aria-label="Edit document">
                        <Pencil className="h-4 w-4" />
                      </Link>
                    </Button>
                    {doc.file_path && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setViewingDoc(doc)}
                        aria-label="Preview document"
                      >
                        <Eye className="h-4 w-4" />
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      loading={loading === doc.id}
                      onClick={() => handleToggle(doc.id, !doc.is_active)}
                    >
                      {doc.is_active ? "Deactivate" : "Activate"}
                    </Button>
                    <Button variant="error" size="sm" loading={loading === doc.id} onClick={() => handleDelete(doc.id)}>
                      Delete
                    </Button>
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
