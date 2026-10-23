"use client";

import { useState } from "react";

import { Download, Eye, Trash2 } from "lucide-react";

import { logError } from "@/lib/errors/logger";

import type { DocumentDetailActions, PendingMember, SignatureForTab } from "./document-detail-tabs";

type FilterTab = "all" | "signed" | "pending";

interface SignaturesTabProps {
  readonly documentName: string;
  readonly signedCount: number;
  readonly totalMembers: number;
  readonly signatures: SignatureForTab[];
  readonly pendingMembers: PendingMember[];
  readonly actions: Pick<DocumentDetailActions, "deleteSignature" | "getSignatureDownloadUrl">;
}

export function SignaturesTab({
  documentName,
  signedCount,
  totalMembers,
  signatures,
  pendingMembers,
  actions,
}: SignaturesTabProps) {
  const [filterTab, setFilterTab] = useState<FilterTab>("all");
  const [search, setSearch] = useState("");
  const [downloading, setDownloading] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);

  const progressPercent = totalMembers > 0 ? Math.round((signedCount / totalMembers) * 100) : 0;

  const filteredSignatures = signatures.filter((sig) => {
    const matchesFilter = filterTab === "all" || filterTab === "signed";
    if (!matchesFilter) return false;
    if (!search) return true;
    const q = search.toLowerCase();
    return sig.memberName.toLowerCase().includes(q) || sig.memberEmail.toLowerCase().includes(q);
  });

  const filteredPending = pendingMembers.filter((member) => {
    const matchesFilter = filterTab === "all" || filterTab === "pending";
    if (!matchesFilter) return false;
    if (!search) return true;
    const q = search.toLowerCase();
    return member.name.toLowerCase().includes(q) || member.email.toLowerCase().includes(q);
  });

  const hasResults = filteredSignatures.length > 0 || filteredPending.length > 0;

  async function handleView(sig: SignatureForTab) {
    if (!sig.signedPdfPath && !sig.signatureImagePath) return;
    setViewing(sig.id);
    try {
      const result = await actions.getSignatureDownloadUrl(sig.id);
      if (!result.success || !result.data) {
        alert("Failed to load file");
        return;
      }
      window.open(result.data, "_blank", "noopener,noreferrer");
    } catch (err) {
      logError(err, { action: "SignaturesTab.handleView", extra: { signatureId: sig.id } });
      alert("Failed to load file");
    } finally {
      setViewing(null);
    }
  }

  async function handleDownload(sig: SignatureForTab) {
    if (!sig.signedPdfPath && !sig.signatureImagePath) return;
    setDownloading(sig.id);
    try {
      const result = await actions.getSignatureDownloadUrl(sig.id);
      if (!result.success || !result.data) {
        alert("Failed to get download URL");
        return;
      }

      const response = await fetch(result.data);
      if (!response.ok) {
        alert("Failed to download file");
        return;
      }

      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      const ext = sig.signedPdfPath ? "pdf" : "png";
      const rawName = `${documentName} - ${sig.memberName}.${ext}`;
      const fileName = rawName
        .replace(/[/\\?%*:|"<>]/g, "-")
        .replace(/\s+/g, " ")
        .trim();

      try {
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = fileName;
        a.click();
      } finally {
        URL.revokeObjectURL(blobUrl);
      }
    } catch (err) {
      logError(err, { action: "SignaturesTab.handleDownload", extra: { signatureId: sig.id } });
      alert("Failed to download file");
    } finally {
      setDownloading(null);
    }
  }

  async function handleDelete(sig: SignatureForTab) {
    if (!confirm(`Remove ${sig.memberName}'s signature on "${documentName}"? They will need to re-sign.`)) return;
    setDeleting(sig.id);
    try {
      const result = await actions.deleteSignature(sig.id);
      if (!result.success) {
        alert(result.error);
      }
    } catch (err) {
      logError(err, { action: "SignaturesTab.handleDelete", extra: { signatureId: sig.id } });
      alert("Failed to delete signature");
    } finally {
      setDeleting(null);
    }
  }

  return (
    <div className="space-y-4">
      {/* Progress card */}
      <div className="card bg-base-100 shadow">
        <div className="card-body gap-3 py-4">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium">Signature progress</span>
            <span className="text-base-content/60">
              {signedCount} / {totalMembers} members ({progressPercent}%)
            </span>
          </div>
          <progress className="progress progress-primary w-full" value={signedCount} max={totalMembers} />
        </div>
      </div>

      {/* Filter tabs + search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="tabs tabs-boxed tabs-sm">
          <button
            type="button"
            className={filterTab === "all" ? "tab tab-active" : "tab"}
            onClick={() => setFilterTab("all")}
          >
            All
          </button>
          <button
            type="button"
            className={filterTab === "signed" ? "tab tab-active" : "tab"}
            onClick={() => setFilterTab("signed")}
          >
            Signed
            <span className="badge badge-ghost badge-xs ml-1.5">{signatures.length}</span>
          </button>
          <button
            type="button"
            className={filterTab === "pending" ? "tab tab-active" : "tab"}
            onClick={() => setFilterTab("pending")}
          >
            Pending
            <span className="badge badge-ghost badge-xs ml-1.5">{pendingMembers.length}</span>
          </button>
        </div>

        <input
          type="text"
          aria-label="Search signatures"
          placeholder="Search by name or email..."
          className="input input-bordered input-sm w-full sm:max-w-xs"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {!hasResults ? (
        <div className="py-10 text-center text-base-content/60 text-sm">
          {signatures.length === 0 && pendingMembers.length === 0
            ? "No signatures recorded yet."
            : "No results match your search."}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Signed table */}
          {filteredSignatures.length > 0 && (
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Member</th>
                    <th className="hidden sm:table-cell">Signed date</th>
                    <th className="hidden sm:table-cell">Legal name</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSignatures.map((sig) => (
                    <tr key={sig.id}>
                      <td>
                        <div>
                          <p className="font-medium">{sig.memberName}</p>
                          <p className="text-base-content/60 text-xs">{sig.memberEmail}</p>
                          <p className="text-base-content/50 text-xs sm:hidden">
                            {formatSignedAt(sig.signedAt)} &middot; {sig.legalName || "—"}
                          </p>
                        </div>
                      </td>
                      <td className="hidden text-sm sm:table-cell">{formatSignedAt(sig.signedAt)}</td>
                      <td className="hidden text-sm sm:table-cell">{sig.legalName || "—"}</td>
                      <td>
                        <div className="flex justify-end gap-1">
                          {(sig.signedPdfPath || sig.signatureImagePath) && (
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

          {/* Pending members list */}
          {filteredPending.length > 0 && (
            <div className="card bg-base-100 shadow">
              <div className="card-body border-base-300 border-b bg-base-200/50 p-4">
                <h3 className="font-medium text-sm">Pending ({filteredPending.length})</h3>
              </div>
              <div className="card-body p-0">
                <ul className="divide-y divide-base-200">
                  {filteredPending.map((member) => (
                    <li key={member.id} className="flex items-center gap-3 px-4 py-3">
                      <span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-warning" aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="truncate font-medium text-sm">{member.name}</p>
                        <p className="truncate text-base-content/60 text-xs">{member.email}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function formatSignedAt(signedAt: string | null): string {
  if (!signedAt) return "—";
  return new Date(signedAt).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
