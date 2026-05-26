"use client";

import { useState } from "react";

import { Button } from "@playaos/ui-kit";
import { Download, Eye, Trash2 } from "lucide-react";

export interface SignaturesTableActions {
  deleteSignature: (id: string) => Promise<{ error?: string; success?: boolean }>;
}

interface Signature {
  id: string;
  documentId: string;
  documentName: string;
  memberName: string;
  memberEmail: string;
  signedAt: string;
  hasEsignature: boolean;
  signedPdfPath: string | null;
}

interface SignaturesTableProps {
  signatures: Signature[];
  actions: SignaturesTableActions;
}

export function SignaturesTable({ signatures, actions }: SignaturesTableProps) {
  const [filter, setFilter] = useState("");
  const [downloading, setDownloading] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);

  const filtered = signatures.filter((sig) => {
    if (!filter) return true;
    const q = filter.toLowerCase();
    return (
      sig.documentName.toLowerCase().includes(q) ||
      sig.memberName.toLowerCase().includes(q) ||
      sig.memberEmail.toLowerCase().includes(q)
    );
  });

  async function handleDownload(sig: Signature) {
    setDownloading(sig.id);

    try {
      const res = await fetch(`/api/admin/documents/signed-pdf?docId=${sig.documentId}&signatureId=${sig.id}`);
      if (res.status === 202) {
        alert("The signed PDF is still being generated. Please try again in a moment.");
        return;
      }
      if (!res.ok) {
        const err = await res.json();
        alert(err.error || "Failed to download signed PDF");
        return;
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${sig.documentName} - ${sig.memberName}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      alert("Failed to download signed PDF");
    } finally {
      setDownloading(null);
    }
  }

  async function handleDelete(sig: Signature) {
    if (!confirm(`Remove ${sig.memberName}'s signature on "${sig.documentName}"? They will need to re-sign.`)) return;
    setDeleting(sig.id);
    try {
      const result = await actions.deleteSignature(sig.id);
      if (result.error) {
        alert(result.error);
      }
    } catch {
      alert("Failed to delete signature");
    } finally {
      setDeleting(null);
    }
  }

  async function handleView(sig: Signature) {
    setViewing(sig.id);
    try {
      const res = await fetch(`/api/admin/documents/signed-pdf?docId=${sig.documentId}&signatureId=${sig.id}`);
      if (res.status === 202) {
        alert("The signed PDF is still being generated. Please try again in a moment.");
        return;
      }
      if (!res.ok) {
        const err = await res.json();
        alert(err.error || "Failed to load signed PDF");
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank");
    } catch {
      alert("Failed to load signed PDF");
    } finally {
      setViewing(null);
    }
  }

  return (
    <div className="space-y-4">
      <input
        type="text"
        placeholder="Filter by document or member name..."
        className="input input-bordered w-full max-w-md"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />

      {filtered.length === 0 ? (
        <div className="py-12 text-center text-base-content/60">
          {signatures.length === 0 ? "No signatures recorded yet." : "No signatures match your filter."}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Document</th>
                <th>Member</th>
                <th>Signed</th>
                <th>Type</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((sig) => (
                <tr key={sig.id}>
                  <td className="font-medium">{sig.documentName}</td>
                  <td>
                    <div>
                      <p>{sig.memberName}</p>
                      <p className="text-base-content/60 text-xs">{sig.memberEmail}</p>
                    </div>
                  </td>
                  <td className="text-sm">
                    {new Date(sig.signedAt).toLocaleDateString("en-US", {
                      year: "numeric",
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                  </td>
                  <td>
                    <span className={`badge badge-sm ${sig.hasEsignature ? "badge-secondary" : "badge-outline"}`}>
                      {sig.hasEsignature ? "E-Signature" : "Checkbox"}
                    </span>
                  </td>
                  <td>
                    <div className="flex gap-1">
                      {sig.hasEsignature &&
                        (sig.signedPdfPath === null ? (
                          <span className="badge badge-warning badge-sm" title="PDF is being generated">
                            Generating...
                          </span>
                        ) : (
                          <>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleView(sig)}
                              disabled={viewing === sig.id}
                              title="View signed PDF"
                            >
                              {viewing === sig.id ? (
                                <span className="loading loading-spinner loading-xs" />
                              ) : (
                                <Eye className="h-4 w-4" />
                              )}
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleDownload(sig)}
                              disabled={downloading === sig.id}
                              title="Download signed PDF"
                            >
                              {downloading === sig.id ? (
                                <span className="loading loading-spinner loading-xs" />
                              ) : (
                                <Download className="h-4 w-4" />
                              )}
                            </Button>
                          </>
                        ))}
                      <Button
                        variant="outline"
                        size="sm"
                        className="btn-error"
                        onClick={() => handleDelete(sig)}
                        disabled={deleting === sig.id}
                        title="Delete signature (member must re-sign)"
                      >
                        {deleting === sig.id ? (
                          <span className="loading loading-spinner loading-xs" />
                        ) : (
                          <Trash2 className="h-4 w-4" />
                        )}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-base-content/40 text-xs">
        Showing {filtered.length} of {signatures.length} signatures
      </p>
    </div>
  );
}
