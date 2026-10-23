"use client";

import { useRef, useState } from "react";

import { ContractEditor } from "@/components/contracts/contract-editor";
import type { Result } from "@/lib/errors/result";

export interface CreateContractDialogActions {
  create: (data: {
    name: string;
    description?: string;
    html_content: string;
    deadline?: string | null;
  }) => Promise<Result<void>>;
}

interface CreateContractDialogProps {
  actions: CreateContractDialogActions;
}

export function CreateContractDialog({ actions }: CreateContractDialogProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [htmlContent, setHtmlContent] = useState("<h1>Contract Title</h1><p>Enter contract content here...</p>");
  const [deadline, setDeadline] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  function openDialog() {
    setError(null);
    dialogRef.current?.showModal();
  }

  function closeDialog(force = false) {
    if (saving && !force) {
      return;
    }

    setName("");
    setDescription("");
    setHtmlContent("<h1>Contract Title</h1><p>Enter contract content here...</p>");
    setDeadline("");
    setError(null);
    setSaving(false);
    dialogRef.current?.close();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !htmlContent.trim()) return;

    setSaving(true);
    setError(null);

    try {
      const result = await actions.create({
        name: name.trim(),
        description: description.trim() || undefined,
        html_content: htmlContent,
        deadline: deadline || null,
      });

      if (result.success) {
        closeDialog(true);
      } else {
        setError(result.error);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to create contract");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <button type="button" className="btn btn-primary" onClick={openDialog}>
        Create Contract
      </button>

      <dialog
        ref={dialogRef}
        className="modal modal-bottom sm:modal-middle"
        onCancel={(event) => {
          if (saving) {
            event.preventDefault();
          }
        }}
        onClose={() => closeDialog()}
      >
        <div className="modal-box max-h-[90vh] max-w-4xl">
          <h3 className="font-bold text-lg">Create HTML Contract</h3>
          <p className="text-base-content/60 text-sm">
            Create a contract that members can sign with a drawn signature. The contract will be converted to PDF after
            signing.
          </p>

          {error && (
            <div role="alert" className="alert alert-error mt-3 text-sm">
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            <fieldset className="fieldset">
              <label htmlFor="contract-name" className="fieldset-legend">
                Contract Name
              </label>
              <input
                id="contract-name"
                type="text"
                className="input input-bordered w-full"
                placeholder="e.g. 2026 Liability Waiver"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </fieldset>

            <fieldset className="fieldset">
              <label htmlFor="contract-desc" className="fieldset-legend">
                Description (optional)
              </label>
              <textarea
                id="contract-desc"
                className="textarea textarea-bordered w-full"
                rows={2}
                placeholder="Brief description of this contract"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </fieldset>

            <fieldset className="fieldset">
              <label htmlFor="contract-deadline" className="fieldset-legend">
                Deadline (optional)
              </label>
              <input
                id="contract-deadline"
                type="date"
                className="input input-bordered w-full"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
              />
            </fieldset>

            <fieldset className="fieldset">
              <span className="fieldset-legend">Contract Content</span>
              <ContractEditor content={htmlContent} onChange={setHtmlContent} placeholder="Write your contract..." />
            </fieldset>

            <div className="flex gap-2 border-base-300 border-t pt-4">
              <button type="button" className="btn btn-outline" onClick={() => closeDialog()} disabled={saving}>
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={!name.trim() || !htmlContent.trim() || saving}
              >
                {saving ? (
                  <>
                    <span className="loading loading-spinner loading-sm" />
                    Creating...
                  </>
                ) : (
                  "Create Contract"
                )}
              </button>
            </div>
          </form>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit" disabled={saving}>
            close
          </button>
        </form>
      </dialog>
    </>
  );
}
