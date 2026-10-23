"use client";

import { useState } from "react";

import { Download, Eye, Trash2 } from "lucide-react";

import type { Result } from "@/lib/errors/result";

export interface SignaturesTableActions {
  deleteSignature: (id: string) => Promise<Result<void>>;
  getSignatureDownloadUrl?: (signatureId: string) => Promise<Result<{ url: string; fileName: string }>>;
}

interface Signature {
  id: string;
  documentId: string;
  documentName: string;
  memberName: string;
  memberEmail: string;
  signedAt: string;
  signedPdfPath: string | null;
  signatureImagePath: string | null;
  legalName: string | null;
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
    if (!sig.signedPdfPath && !sig.signatureImagePath) return;
    setDownloading(sig.id);

    try {
      const result = await actions.getSignatureDownloadUrl?.(sig.id);
      if (!result?.success || !result.data) {
        alert("Failed to get download URL");
        return;
      }

      const response = await fetch(result.data.url);
      if (!response.ok) {
        alert("Failed to download file");
        return;
      }

      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);

      try {
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = result.data.fileName;
        a.click();
      } finally {
        URL.revokeObjectURL(blobUrl);
      }
    } catch {
      alert("Failed to download file");
    } finally {
      setDownloading(null);
    }
  }

  async function handleDelete(sig: Signature) {
    if (!confirm(`Remove ${sig.memberName}'s signature on "${sig.documentName}"? They will need to re-sign.`)) return;
    setDeleting(sig.id);
    try {
      const result = await actions.deleteSignature(sig.id);
      if (!result.success) {
        alert(result.error);
      }
    } catch {
      alert("Failed to delete signature");
    } finally {
      setDeleting(null);
    }
  }

  async function handleView(sig: Signature) {
    if (!sig.signedPdfPath && !sig.signatureImagePath) return;
    setViewing(sig.id);
    try {
      const result = await actions.getSignatureDownloadUrl?.(sig.id);
      if (!result?.success || !result.data) {
        alert("Failed to load file");
        return;
      }
      window.open(result.data.url, "_blank", "noopener,noreferrer");
    } catch {
      alert("Failed to load file");
    } finally {
      setViewing(null);
    }
  }

  return (
    <div className="space-y-4">
      <fieldset className="fieldset max-w-md">
        <label htmlFor="signature-filter" className="fieldset-legend">
          Search signatures
        </label>
        <input
          id="signature-filter"
          type="text"
          placeholder="Filter by document or member name..."
          className="input input-bordered w-full"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </fieldset>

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
                <th className="hidden sm:table-cell">Signed</th>
                <th className="hidden sm:table-cell">Legal Name</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((sig) => (
                <tr key={sig.id}>
                  <td className="font-medium">
                    <div className="space-y-1">
                      <p>{sig.documentName}</p>
                      <p className="text-base-content/60 text-xs sm:hidden">{formatSignedAt(sig.signedAt)}</p>
                    </div>
                  </td>
                  <td>
                    <div>
                      <p>{sig.memberName}</p>
                      <p className="text-base-content/60 text-xs">{sig.memberEmail}</p>
                      <p className="text-base-content/60 text-xs sm:hidden">Legal name: {sig.legalName || "-"}</p>
                    </div>
                  </td>
                  <td className="hidden text-sm sm:table-cell">{formatSignedAt(sig.signedAt)}</td>
                  <td className="hidden text-sm sm:table-cell">{sig.legalName || "-"}</td>
                  <td>
                    <div className="flex gap-1 sm:justify-end">
                      {(sig.signedPdfPath || sig.signatureImagePath) && actions.getSignatureDownloadUrl && (
                        <>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm btn-square"
                            onClick={() => handleView(sig)}
                            disabled={viewing === sig.id}
                            aria-label={sig.signedPdfPath ? "View signed PDF" : "View signature image"}
                            title={sig.signedPdfPath ? "View signed PDF" : "View signature image"}
                          >
                            {viewing === sig.id ? (
                              <span className="loading loading-spinner loading-xs" />
                            ) : (
                              <Eye className="h-4 w-4" />
                            )}
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm btn-square"
                            onClick={() => handleDownload(sig)}
                            disabled={downloading === sig.id}
                            aria-label={sig.signedPdfPath ? "Download signed PDF" : "Download signature image"}
                            title={sig.signedPdfPath ? "Download signed PDF" : "Download signature image"}
                          >
                            {downloading === sig.id ? (
                              <span className="loading loading-spinner loading-xs" />
                            ) : (
                              <Download className="h-4 w-4" />
                            )}
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost btn-error btn-sm btn-square"
                        onClick={() => handleDelete(sig)}
                        disabled={deleting === sig.id}
                        aria-label="Delete signature"
                        title="Delete signature (member must re-sign)"
                      >
                        {deleting === sig.id ? (
                          <span className="loading loading-spinner loading-xs" />
                        ) : (
                          <Trash2 className="h-4 w-4" />
                        )}
                      </button>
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

function formatSignedAt(signedAt: string | null) {
  if (!signedAt) {
    return "-";
  }

  return new Date(signedAt).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
