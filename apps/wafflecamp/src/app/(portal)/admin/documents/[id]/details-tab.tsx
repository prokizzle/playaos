"use client";

import { useEffect, useRef, useState } from "react";

import { logError } from "@/lib/errors/logger";
import type { DocumentRow } from "@/types/documents";

import type { DocumentDetailActions } from "./document-detail-tabs";

type DocumentType = "required" | "resource" | "bike_waiver";

interface DetailsTabProps {
  readonly document: DocumentRow;
  readonly actions: Pick<DocumentDetailActions, "updateMetadata" | "deleteDocument">;
}

export function DetailsTab({ document, actions }: DetailsTabProps) {
  const [name, setName] = useState(document.name);
  const [description, setDescription] = useState(document.description ?? "");
  const [documentType, setDocumentType] = useState<DocumentType>(document.document_type as DocumentType);
  const [deadline, setDeadline] = useState(document.deadline ?? "");
  const [isActive, setIsActive] = useState(document.is_active ?? false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (successTimerRef.current) clearTimeout(successTimerRef.current);
    };
  }, []);

  async function handleSave() {
    setError(null);
    setSuccess(false);
    setSaving(true);
    try {
      const result = await actions.updateMetadata({
        name,
        description: description.trim() || null,
        document_type: documentType,
        deadline: deadline || null,
        isActive,
      });
      if (result.success) {
        setSuccess(true);
        if (successTimerRef.current) clearTimeout(successTimerRef.current);
        successTimerRef.current = setTimeout(() => setSuccess(false), 3000);
      } else {
        setError(result.error);
      }
    } catch (err) {
      logError(err, { action: "DetailsTab.handleSave" });
      setError("Failed to save changes");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!confirm("Are you sure you want to delete this document? This cannot be undone.")) {
      return;
    }
    setError(null);
    setDeleting(true);
    try {
      const result = await actions.deleteDocument();
      if (!result.success) {
        setError(result.error);
      }
    } catch (err) {
      logError(err, { action: "DetailsTab.handleDelete" });
      setError("Failed to delete document");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="card bg-base-100 shadow">
        <div className="card-body border-base-300 border-b">
          <h2 className="card-title text-base">Document Metadata</h2>
        </div>

        <div className="card-body space-y-4">
          {error && (
            <div role="alert" className="alert alert-error text-sm">
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div role="alert" className="alert alert-success text-sm">
              <span>Changes saved successfully.</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="fieldset">
              <label htmlFor="document-name" className="fieldset-legend">
                Document Name
              </label>
              <input
                id="document-name"
                type="text"
                className="input input-bordered w-full"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>

            <div className="fieldset">
              <label htmlFor="document-type" className="fieldset-legend">
                Document Type
              </label>
              <select
                id="document-type"
                className="select select-bordered w-full"
                value={documentType}
                onChange={(e) => setDocumentType(e.target.value as DocumentType)}
              >
                <option value="required">Required (Signature)</option>
                <option value="resource">Resource</option>
                <option value="bike_waiver">Bike Waiver</option>
              </select>
            </div>

            <div className="fieldset">
              <label htmlFor="document-deadline" className="fieldset-legend">
                Deadline
              </label>
              <input
                id="document-deadline"
                type="date"
                className="input input-bordered w-full"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
              />
            </div>

            <div className="fieldset">
              <label htmlFor="document-status" className="fieldset-legend">
                Status
              </label>
              <div className="flex items-center gap-3 pt-1">
                <input
                  id="document-status"
                  type="checkbox"
                  className="toggle toggle-primary"
                  checked={isActive ?? false}
                  onChange={(e) => setIsActive(e.target.checked)}
                />
                <span className="text-sm">{isActive ? "Active" : "Inactive"}</span>
              </div>
            </div>
          </div>

          <div className="fieldset">
            <label htmlFor="document-description" className="fieldset-legend">
              Description
            </label>
            <textarea
              id="document-description"
              className="textarea textarea-bordered w-full"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional description..."
            />
          </div>

          <div className="space-y-1 text-base-content/50 text-sm">
            <div>Year: {document.year}</div>
            <div>Created: {document.created_at ? new Date(document.created_at).toLocaleDateString() : "—"}</div>
          </div>

          <div className="flex justify-end border-base-300 border-t pt-4">
            <button type="button" className="btn btn-primary" disabled={saving || !name.trim()} onClick={handleSave}>
              {saving ? <span className="loading loading-spinner loading-sm" /> : null}
              Save Changes
            </button>
          </div>
        </div>
      </div>

      <div className="card border border-error/30 bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title text-base text-error">Danger Zone</h2>
          <p className="text-base-content/60 text-sm">
            Permanently delete this document and all associated signatures. This action cannot be undone.
          </p>
          <div className="mt-2">
            <button
              type="button"
              className="btn btn-error btn-outline btn-sm"
              disabled={deleting}
              onClick={handleDelete}
            >
              {deleting ? <span className="loading loading-spinner loading-sm" /> : null}
              Delete Document
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
